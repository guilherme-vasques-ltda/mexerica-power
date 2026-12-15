import { randomUUID } from 'node:crypto'

import { ancestry, validPid } from './process-system.ts'

import type { ProcessTable, SystemProcess } from './process-system.ts'

export type PageOwner = object

type Registration = {
  pid: number
  source: 'exec' | 'terminal'
  sessionId?: string
  terminalId?: string
  owner?: PageOwner
  terminate?: () => void
}

export type TrackedProcess = Readonly<
  Registration & {
    id: string
    startedAt: number
    birthIdentity?: string
  }
>

export class LocalProcessRegistry {
  private readonly roots = new Map<number, TrackedProcess>()
  private readonly read: (pid: number) => SystemProcess | undefined
  private readonly changed: (root: TrackedProcess, removed: boolean) => void
  private disposed = false

  constructor(
    read: (pid: number) => SystemProcess | undefined,
    changed: LocalProcessRegistry['changed'],
  ) {
    this.read = read
    this.changed = changed
  }

  register(input: Registration) {
    if (this.disposed || !validPid(input.pid) || input.pid === process.pid) return
    const identity = this.read(input.pid)
    const root: TrackedProcess = Object.freeze({
      ...input,
      id: randomUUID(),
      startedAt: Date.now(),
      birthIdentity: identity?.birth,
    })
    const previous = this.roots.get(root.pid)

    if (previous) this.unregister(previous)
    this.roots.set(root.pid, root)
    this.changed(root, false)

    return { root, dispose: () => this.unregister(root) }
  }

  private unregister(root: TrackedProcess) {
    if (this.roots.get(root.pid) !== root) return
    this.roots.delete(root.pid)
    this.changed(root, true)
  }

  /** CIM is asynchronous. Only bind a direct child born during this spawn window. */
  bindWindows(table: ProcessTable) {
    for (const root of this.roots.values()) {
      const row = table.get(root.pid)

      if (
        !this.birth(root) &&
        row?.ppid === process.pid &&
        row.bornAt >= root.startedAt - 2_000 &&
        row.bornAt <= root.startedAt + 1_000
      ) {
        // Keep registration identity stable for its dispose callback.
        this.windowsBirth.set(root, row.birth)
      }
    }
  }

  private readonly windowsBirth = new WeakMap<TrackedProcess, string>()

  birth(root: TrackedProcess) {
    return root.birthIdentity ?? this.windowsBirth.get(root)
  }

  resolveOwnership(pid: number, read: (pid: number) => SystemProcess | undefined) {
    let parent = pid

    for (const row of ancestry(pid, read)) {
      const root = this.roots.get(row.pid)

      if (root) return this.birth(root) === row.birth ? root : null
      parent = row.ppid
    }

    // Only a complete chain to the OS root proves the process is external.
    return parent <= 1 ? undefined : null
  }

  list(): readonly TrackedProcess[] {
    return [...this.roots.values()]
  }

  dispose() {
    this.disposed = true
    for (const root of this.roots.values()) this.unregister(root)
  }
}
