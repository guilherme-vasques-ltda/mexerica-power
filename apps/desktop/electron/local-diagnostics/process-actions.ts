import { randomUUID } from 'node:crypto'

import { endpointKey } from './ports.ts'
import { validPid } from './process-system.ts'

import type {
  LocalProcess,
  LocalProcessActionRequest,
  ProcessActionResult,
} from '../../src/api/local-diagnostics-types.ts'
import type { Listener } from './ports.ts'
import type { PageOwner, TrackedProcess } from './process-registry.ts'
import type { ProcessTable, SystemProcess } from './process-system.ts'

const GRANT_MS = 30_000
const MAX_GRANTS = 4_096
const MAX_PAUSED = 16

type Target = { root: TrackedProcess; row: SystemProcess; endpoint?: Listener }
type Grant = Target & { id: string; expires: number; key: string }
export type TerminationDetails = {
  name: string | null
  pid: number
  port?: number
  wholeExecution: boolean
}

type ActionDependencies = {
  platform: NodeJS.Platform
  now: () => number
  signal: (pid: number, signal: 'SIGSTOP' | 'SIGCONT' | 'SIGTERM') => void
  inspect: (signal: AbortSignal) => Promise<ProcessTable>
  readPosix: (pid: number) => SystemProcess | undefined
  owns: (
    row: SystemProcess,
    root: TrackedProcess,
    read: (pid: number) => SystemProcess | undefined,
  ) => boolean
  verifyEndpoint: (row: SystemProcess, endpoint: Listener, signal: AbortSignal) => Promise<boolean>
  changed: () => void
}

const failure = (
  reason: Exclude<ProcessActionResult, { ok: true }>['reason'],
): ProcessActionResult => ({ ok: false, reason })
const targetKey = ({ row }: Target) => `${String(row.pid)}:${row.birth}`

export function parseAction(value: unknown): LocalProcessActionRequest | null {
  if (!value || typeof value !== 'object' || !('processId' in value) || !('action' in value))
    return null
  if (Object.keys(value).some((key) => key !== 'processId' && key !== 'action')) return null
  const { processId, action } = value

  if (
    typeof processId !== 'string' ||
    !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(processId)
  )
    return null
  if (action !== 'pause' && action !== 'resume' && action !== 'terminate') return null

  return { processId, action }
}

export class ProcessActions {
  private readonly deps: ActionDependencies
  private readonly grants = new Map<string, Grant>()
  private readonly grantKeys = new Map<string, string>()
  private readonly paused = new Map<string, Grant>()
  private readonly busy = new Set<string>()
  private readonly abort = new AbortController()

  constructor(deps: ActionDependencies) {
    this.deps = deps
  }

  private get posix() {
    return this.deps.platform === 'linux' || this.deps.platform === 'darwin'
  }

  describe(owner: PageOwner, target: Target): LocalProcess {
    const { root, row, endpoint } = target
    const owned = root.owner === owner && validPid(row.pid) && row.pid !== process.pid
    const canTerminate =
      owned && (Boolean(endpoint) || row.pid !== root.pid || root.source === 'exec')
    const canPause = canTerminate && this.posix && !endpoint
    const view = {
      name: row.name,
      source: root.source,
      terminalId: owned ? root.terminalId : undefined,
      canPause,
      canTerminate,
    }

    if (!canTerminate || this.abort.signal.aborted) return view
    const now = this.deps.now()
    const key = JSON.stringify([root.id, targetKey(target), endpoint && endpointKey(endpoint)])
    const existing = this.grantKeys.get(key)
    const id = existing ?? randomUUID()

    if (!existing && this.grants.size >= MAX_GRANTS) this.sweep()
    if (!existing && this.grants.size >= MAX_GRANTS)
      return { ...view, canPause: false, canTerminate: false }
    this.grants.set(id, { ...target, id, key, expires: now + GRANT_MS })
    this.grantKeys.set(key, id)

    return { ...view, processId: id }
  }

  pausedFor(owner: PageOwner) {
    return [...this.paused.values()]
      .filter(({ root }) => root.owner === owner)
      .map(({ root, row, id }) => ({
        processId: id,
        name: row.name,
        source: root.source,
        terminalId: root.terminalId,
        canPause: false,
        canTerminate: true,
      }))
  }

  private forget(grant: Grant) {
    this.grants.delete(grant.id)
    this.grantKeys.delete(grant.key)
  }

  sweep(table?: ProcessTable) {
    if (table) {
      for (const grant of this.paused.values()) {
        if (this.current(grant, table)) continue
        try {
          this.resume(grant)
        } catch {
          // A still-paused process stays in the journal for the next cleanup.
        }
      }
    }
    const now = this.deps.now()

    for (const grant of this.grants.values()) {
      if (grant.expires <= now && !this.paused.has(targetKey(grant))) this.forget(grant)
    }
  }

  private current(grant: Grant, table: ProcessTable) {
    const row = table.get(grant.row.pid)

    return (
      row?.birth === grant.row.birth && this.deps.owns(row, grant.root, (pid) => table.get(pid))
    )
  }

  async act(
    owner: PageOwner,
    request: LocalProcessActionRequest,
    page: AbortSignal,
    confirm: (target: TerminationDetails) => Promise<boolean>,
  ): Promise<ProcessActionResult> {
    const grant = this.grants.get(request.processId)
    const now = this.deps.now()

    if (!grant) return failure('not-found')
    const key = targetKey(grant)
    const paused = this.paused.get(key)

    if (grant.expires <= now && paused?.id !== grant.id) return failure('not-found')
    if (grant.root.owner !== owner || !validPid(grant.row.pid) || grant.row.pid === process.pid)
      return failure('not-owned')
    if (request.action !== 'terminate' && (!this.posix || grant.endpoint))
      return failure('unsupported')
    if (this.busy.has(key)) return failure('failed')
    const signal = AbortSignal.any([page, this.abort.signal])

    this.busy.add(key)
    try {
      return await this.perform(grant, request, signal, confirm)
    } catch (error) {
      if (signal.aborted) return failure('cancelled')
      const code = (error as NodeJS.ErrnoException).code

      if (code === 'EPERM' || code === 'EACCES') return failure('permission-denied')
      if (code === 'ESRCH') return failure('stale-process')

      return failure('failed')
    } finally {
      this.busy.delete(key)
    }
  }

  private async perform(
    grant: Grant,
    { action }: LocalProcessActionRequest,
    signal: AbortSignal,
    confirm: (target: TerminationDetails) => Promise<boolean>,
  ): Promise<ProcessActionResult> {
    const { root, row, endpoint } = grant
    const key = targetKey(grant)
    const wholeExecution = root.source === 'exec' && row.pid === root.pid

    signal.throwIfAborted()
    if (!this.current(grant, await this.deps.inspect(signal))) return failure('stale-process')
    if (action === 'terminate') {
      if (!(await confirm({ name: row.name, pid: row.pid, port: endpoint?.port, wholeExecution })))
        return failure('cancelled')
      signal.throwIfAborted()
      if (endpoint && !(await this.deps.verifyEndpoint(row, endpoint, signal)))
        return failure('stale-process')
      if (!this.current(grant, await this.deps.inspect(signal))) return failure('stale-process')
    }
    signal.throwIfAborted()
    const current = this.posix ? this.currentPosix(grant) : undefined

    if (this.posix && !current) return failure('stale-process')
    if (action === 'pause') {
      if (!this.paused.has(key)) {
        if (current?.stopped || this.paused.size >= MAX_PAUSED) return failure('failed')
        this.deps.signal(row.pid, 'SIGSTOP')
        this.paused.set(key, grant)
      }
    } else if (action === 'resume') {
      if (this.paused.get(key)?.id !== grant.id) return failure('not-found')
      this.deps.signal(row.pid, 'SIGCONT')
      this.paused.delete(key)
    } else {
      if (wholeExecution && !root.terminate) return failure('unsupported')
      if (this.paused.has(key)) this.resume(grant)
      if (wholeExecution) root.terminate?.()
      else this.deps.signal(row.pid, 'SIGTERM')
      if (endpoint) this.forget(grant)
    }
    this.deps.changed()

    return { ok: true }
  }

  private currentPosix({ root, row }: Target) {
    const current = this.deps.readPosix(row.pid)

    if (current?.birth !== row.birth) return
    // macOS ps exposes birth to the second. A replacement can't share the
    // birth timestamp once that second has ended.
    if (this.deps.platform === 'darwin' && this.deps.now() - current.bornAt < 1_000) return
    const owns = this.deps.owns(current, root, (pid) =>
      pid === current.pid ? current : this.deps.readPosix(pid),
    )

    return owns ? current : undefined
  }

  private resume(grant: Grant) {
    const { row } = grant

    if (this.deps.readPosix(row.pid)?.birth !== row.birth) {
      this.paused.delete(targetKey(grant))

      return
    }
    try {
      this.deps.signal(row.pid, 'SIGCONT')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    }
    this.paused.delete(targetKey(grant))
  }

  release(root?: TrackedProcess, owner?: PageOwner) {
    for (const grant of this.paused.values()) {
      if ((root && grant.root !== root) || (owner && grant.root.owner !== owner)) continue
      try {
        this.resume(grant)
      } catch {
        // Keep a failed resume available for another cleanup attempt.
      }
    }
    for (const grant of this.grants.values()) {
      if ((root && grant.root !== root) || (owner && grant.root.owner !== owner)) continue
      if (!this.paused.has(targetKey(grant))) this.forget(grant)
    }
  }

  dispose() {
    this.abort.abort()
    this.release()
  }
}
