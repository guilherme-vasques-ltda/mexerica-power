import { watchConflictOutput } from './conflict-output.ts'
import { DiagnosticsPorts } from './port-inspector.ts'
import { createPortCollector } from './ports-system.ts'
import { matchesConflict } from './ports.ts'
import { CpuPressure, normalizeThermal, SAMPLE_MS, stepThermal } from './pressure.ts'
import { ProcessActions } from './process-actions.ts'
import { LocalProcessRegistry } from './process-registry.ts'
import { createProcessSystem } from './process-system.ts'

import type {
  LocalDiagnosticsEvent,
  LocalDiagnosticsState,
  LocalProcessActionRequest,
} from '../../src/api/local-diagnostics-types.ts'
import type { ConflictEndpoint } from './address-in-use.ts'
import type { PortCapture } from './port-inspector.ts'
import type { TerminationDetails } from './process-actions.ts'
import type { PageOwner, TrackedProcess } from './process-registry.ts'
import type { SystemProcess } from './process-system.ts'

type RawConflict = ConflictEndpoint & { detectedAt: number; ports?: PortCapture }
type EventType = LocalDiagnosticsEvent['type']
type Register = Parameters<LocalProcessRegistry['register']>[0]
type Dependencies = {
  system: ReturnType<typeof createProcessSystem>
  collect: ReturnType<typeof createPortCollector>
  now: () => number
  monotonic: () => number
  signal: typeof process.kill
}

export class LocalDiagnosticsService {
  private readonly deps: Dependencies
  private readonly registry: LocalProcessRegistry
  private readonly ports: DiagnosticsPorts
  private readonly actions: ProcessActions
  private readonly cpu = new CpuPressure()
  private readonly abort = new AbortController()
  private readonly conflicts = new Map<PageOwner | undefined, RawConflict>()
  private readonly closedPages = new WeakSet<PageOwner>()
  private readonly outputs = new Map<TrackedProcess, ReturnType<typeof watchConflictOutput>>()
  private readonly subscribers = new Map<PageOwner, (event: LocalDiagnosticsEvent) => void>()
  private thermal = stepThermal({ thermal: 'unknown', thermalNotice: null }, 'unknown', 0)
  private activeCpu = this.cpu.sample([], 0)
  private revision = 0
  private running = false
  private sleeping = false
  private sampling?: AbortController
  private timer?: ReturnType<typeof setTimeout>
  constructor(deps: Partial<Dependencies> = {}) {
    const system = deps.system ?? createProcessSystem()

    this.deps = {
      system,
      collect: createPortCollector(system.platform),
      now: Date.now,
      monotonic: () => performance.now(),
      signal: (pid, signal) => process.kill(pid, signal),
      ...deps,
    }
    this.registry = new LocalProcessRegistry(system.readPosix, (root, removed) => {
      if (removed) {
        this.actions.release(root)
        this.activeCpu.delete(root.id)
      }
      this.ports.invalidate()
      this.emit('process-changed')
      this.schedule(0)
    })
    this.actions = new ProcessActions({
      platform: system.platform,
      readPosix: system.readPosix,
      signal: this.deps.signal,
      now: this.deps.now,
      inspect: (signal) => this.inspect(signal),
      owns: (row, root, read) => this.registry.resolveOwnership(row.pid, read) === root,
      verifyEndpoint: (row, endpoint, signal) => this.ports.verify(row, endpoint, signal),
      changed: () => {
        this.ports.invalidate()
        this.emit('process-changed')
      },
    })
    this.ports = new DiagnosticsPorts({
      inspect: (signal) => this.inspect(signal),
      ownerOf: (row, table) => this.ownerOf(row, table),
      describe: (owner, target) => this.actions.describe(owner, target),
      collect: this.deps.collect,
      now: this.deps.now,
    })
  }

  register(input: Register) {
    const registration = this.registry.register(input)
    const { owner } = input

    if (!registration) return
    const { root, dispose } = registration
    const output = watchConflictOutput((conflict) => this.conflict(owner, conflict), this.deps.now)

    this.outputs.set(root, output)

    return {
      output: (...args: Parameters<typeof output.output>) => output.output(...args),
      invalidate: dispose,
      dispose: () => {
        dispose()
        output.dispose()
        this.outputs.delete(root)
      },
    }
  }

  private async inspect(signal: AbortSignal) {
    const table = await this.deps.system.list(AbortSignal.any([signal, this.abort.signal]))

    if (this.deps.system.platform === 'win32') this.registry.bindWindows(table)

    return table
  }

  private ownerOf(row: SystemProcess, table: Awaited<ReturnType<Dependencies['system']['list']>>) {
    return this.registry.resolveOwnership(row.pid, (pid) => table.get(pid))
  }

  listPorts(owner: PageOwner, fresh = false) {
    return this.ports.snapshot(owner, this.revision, fresh)
  }

  private conflict(owner: PageOwner | undefined, endpoint: ConflictEndpoint) {
    if (this.abort.signal.aborted || (owner && this.closedPages.has(owner))) return
    const conflict: RawConflict = { ...endpoint, detectedAt: this.deps.now() }

    this.conflicts.set(owner, conflict)
    this.emit('port-conflict', owner)
    this.ports.invalidate()
    void this.ports.list().then((ports) => {
      if (this.conflicts.get(owner) !== conflict) return
      conflict.ports = ports
      this.emit('ports-changed', owner)
    })
  }

  state(owner: PageOwner): LocalDiagnosticsState {
    const personal = this.conflicts.get(owner)
    const global = this.conflicts.get(undefined)
    const found =
      personal && (!global || personal.detectedAt >= global.detectedAt) ? personal : global
    const cpu = this.registry.list().flatMap((root) => {
      const active = this.activeCpu.get(root.id)

      if (!active || (root.owner && root.owner !== owner)) return []
      const view = this.actions.describe(owner, { root, row: active.target })

      return [{ ...view, cpu: Math.round(active.cpu), notice: active.notice, key: root.id }]
    })
    const listeners =
      found?.ports?.rows
        .filter((row) => matchesConflict(row, found.port, found.address))
        .map((row) =>
          this.ports.listener(
            owner,
            row,
            found.ports?.processes ?? new Map<number, SystemProcess>(),
          ),
        ) ?? []

    return {
      revision: this.revision,
      pressure: { ...this.thermal, cpu },
      paused: this.actions.pausedFor(owner),
      conflict: found
        ? { port: found.port, address: found.address, detectedAt: found.detectedAt, listeners }
        : null,
    }
  }

  subscribe(owner: PageOwner, callback: (event: LocalDiagnosticsEvent) => void) {
    if (!this.abort.signal.aborted) this.subscribers.set(owner, callback)

    return () => {
      if (this.subscribers.get(owner) === callback) this.subscribers.delete(owner)
    }
  }

  private emit(type: EventType, only?: PageOwner) {
    if (this.abort.signal.aborted) return
    this.revision++
    for (const [owner, callback] of this.subscribers) {
      if (!only || only === owner) callback({ type, state: this.state(owner) })
    }
  }

  pageGone(owner: PageOwner) {
    this.closedPages.add(owner)
    this.subscribers.delete(owner)
    this.conflicts.delete(owner)
    this.actions.release(undefined, owner)
  }

  action(
    owner: PageOwner,
    request: LocalProcessActionRequest,
    page: AbortSignal,
    confirm: (target: TerminationDetails) => Promise<boolean>,
  ) {
    return this.actions.act(owner, request, page, confirm)
  }

  start() {
    if (this.running || this.abort.signal.aborted) return
    this.running = true
    this.schedule(0)
  }

  thermalChanged(value: unknown) {
    const next = stepThermal(this.thermal, normalizeThermal(value), this.deps.now())

    if (
      this.thermal.thermal !== next.thermal ||
      this.thermal.thermalNotice !== next.thermalNotice
    ) {
      this.thermal = next
      this.emit('pressure')
      this.schedule(SAMPLE_MS)
    }
  }

  suspend(sleeping: boolean) {
    this.sleeping = sleeping
    this.sampling?.abort()
    clearTimeout(this.timer)
    this.timer = undefined
    this.cpu.reset()
    this.activeCpu.clear()
    this.emit('pressure')
    this.schedule(0)
  }

  private schedule(delay: number) {
    if (!this.running || this.sleeping || this.sampling || this.timer) return
    if (!this.registry.list().length && this.thermal.thermalNotice === null) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.sample()
    }, delay)
    this.timer.unref()
  }

  private async sample() {
    const controller = new AbortController()

    this.sampling = controller
    try {
      if (this.registry.list().length) {
        const table = await this.inspect(
          AbortSignal.any([controller.signal, AbortSignal.timeout(3_000)]),
        )

        if (controller.signal.aborted) return
        const owned = [...table.values()].flatMap((row) => {
          const root = this.ownerOf(row, table)

          return root ? [{ rootId: root.id, process: row }] : []
        })

        this.activeCpu = this.cpu.sample(owned, this.deps.monotonic())
        this.actions.sweep(table)
        this.emit('pressure')
      } else this.cpu.reset()
      this.thermalChanged(this.thermal.thermal)
    } catch {
      if (controller.signal.aborted) return
      this.cpu.reset()
      this.activeCpu.clear()
      this.emit('pressure')
    } finally {
      this.sampling = undefined
      this.schedule(SAMPLE_MS)
    }
  }

  dispose() {
    if (this.abort.signal.aborted) return
    this.running = false
    this.abort.abort()
    clearTimeout(this.timer)
    this.sampling?.abort()
    this.ports.dispose()
    this.actions.dispose()
    this.subscribers.clear()
    this.conflicts.clear()
    for (const output of this.outputs.values()) output.dispose()
    this.outputs.clear()
    this.registry.dispose()
  }
}

export const localDiagnostics = new LocalDiagnosticsService()
