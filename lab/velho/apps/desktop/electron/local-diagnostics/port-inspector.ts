import { endpointKey } from './ports.ts'

import type { LocalListener } from '../../shared/types/local-diagnostics-types.ts'
import type { CollectedPorts } from './ports-system.ts'
import type { Listener } from './ports.ts'
import type { ProcessActions } from './process-actions.ts'
import type { PageOwner, TrackedProcess } from './process-registry.ts'
import type { ProcessTable, SystemProcess } from './process-system.ts'

const unavailable = (): CollectedPorts => ({ status: 'unavailable', rows: [] })

export type PortCapture = CollectedPorts & { capturedAt: number; processes: ProcessTable }

export class PortInspector {
  private readonly capture: (signal: AbortSignal) => Promise<PortCapture>
  private readonly now: () => number
  private readonly abort = new AbortController()
  private current?: PortCapture
  private pending?: Promise<PortCapture>

  constructor(capture: PortInspector['capture'], now = Date.now) {
    this.capture = capture
    this.now = now
  }

  list(fresh = false): Promise<PortCapture> {
    if (this.abort.signal.aborted) return Promise.resolve(this.unavailable())
    if (this.pending) return this.pending
    if (!fresh && this.current && this.now() - this.current.capturedAt < 5_000)
      return Promise.resolve(this.current)
    const signal = AbortSignal.any([this.abort.signal, AbortSignal.timeout(7_000)])

    this.pending = this.capture(signal)
      .then(
        (capture) => (signal.aborted ? this.unavailable() : capture),
        () => this.unavailable(),
      )
      .then((capture) => {
        this.current = capture

        return capture
      })
      .finally(() => {
        this.pending = undefined
      })

    return this.pending
  }

  protected async waitForCapture() {
    await this.pending
  }

  private unavailable(): PortCapture {
    return { ...unavailable(), capturedAt: this.now(), processes: new Map() }
  }

  invalidate() {
    this.current = undefined
  }

  dispose() {
    this.abort.abort()
    this.invalidate()
  }
}

type PortDependencies = {
  inspect: (signal: AbortSignal) => Promise<ProcessTable>
  collect: (tracked: ProcessTable, signal: AbortSignal) => Promise<CollectedPorts>
  ownerOf: (row: SystemProcess, table: ProcessTable) => TrackedProcess | undefined | null
  describe: ProcessActions['describe']
  now: () => number
}

export class DiagnosticsPorts extends PortInspector {
  private readonly deps: PortDependencies

  constructor(deps: PortDependencies) {
    super(async (signal) => {
      const processes = await deps.inspect(signal).catch(() => new Map<number, SystemProcess>())
      const tracked: ProcessTable = new Map()

      for (const row of processes.values()) {
        if (deps.ownerOf(row, processes)) tracked.set(row.pid, row)
      }
      const collected = await deps.collect(tracked, signal)
      const missing = collected.rows.some(({ pid }) => pid !== null && !processes.has(pid))

      return {
        ...collected,
        status: collected.status === 'ok' && missing ? 'partial' : collected.status,
        processes,
        capturedAt: deps.now(),
      }
    }, deps.now)
    this.deps = deps
  }

  listener(owner: PageOwner, row: Listener, table: ProcessTable): LocalListener {
    const process = row.pid === null ? undefined : table.get(row.pid)
    const root = process ? this.deps.ownerOf(process, table) : null
    const view = process && root && this.deps.describe(owner, { root, row: process, endpoint: row })

    return {
      address: row.address,
      port: row.port,
      family: row.family,
      pid: row.pid,
      name: row.name ?? process?.name ?? null,
      ownership: root ? 'managed' : root === null ? 'unknown' : 'external',
      terminalId: view?.terminalId,
      processId: view?.processId,
      canTerminate: view?.canTerminate ?? false,
    }
  }

  async snapshot(owner: PageOwner, revision: number, fresh: boolean) {
    const { rows, status, processes, capturedAt } = await this.list(fresh)

    return {
      status,
      capturedAt,
      revision,
      listeners: rows.map((row) => this.listener(owner, row, processes)),
    }
  }

  async verify(row: SystemProcess, endpoint: Listener, signal: AbortSignal) {
    // Finish older observations before asking the OS for a fresh one.
    await this.waitForCapture()
    signal.throwIfAborted()
    const capture = await this.list(true)

    if (signal.aborted || capture.processes.get(row.pid)?.birth !== row.birth) return false

    return capture.rows.some(
      (candidate) =>
        candidate.pid === row.pid &&
        endpointKey(candidate) === endpointKey(endpoint) &&
        (!endpoint.inode || endpoint.inode === candidate.inode),
    )
  }
}
