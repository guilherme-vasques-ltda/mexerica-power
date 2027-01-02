// MEP-997: what uses the most RAM on the machine, by Bot: each running agent runtime with every
// process under it. Reading every process costs more than the RAM figure, so it is read at most
// every 30 seconds.
import { listHostProcesses } from '../../local-runtime/memory-protection-host.ts'

import type { RunningRuntime } from '../../local-runtime/controller-types.ts'
import type { HostProcess } from '../../local-runtime/memory-protection-host.ts'

export type SessionMemory = { label: string; bytes: number }

const MAX_SESSIONS = 5

export const SESSION_MEMORY_EVERY_MS = 30_000

/** How to add up what a process and everything under it use. */
export function memoryUnder(processes: readonly HostProcess[]) {
  const children = new Map<number, HostProcess[]>()
  const byPid = new Map(processes.map((proc) => [proc.pid, proc]))

  for (const proc of processes) children.set(proc.ppid, [...(children.get(proc.ppid) ?? []), proc])
  const treeBytes = (pid: number) => {
    const seen = new Set<number>()
    const stack = [pid]
    let bytes = 0

    while (stack.length) {
      const next = stack.pop()!

      if (seen.has(next)) continue
      seen.add(next)
      bytes += byPid.get(next)?.rssBytes ?? 0
      for (const child of children.get(next) ?? []) stack.push(child.pid)
    }

    return bytes
  }

  return { treeBytes, byPid, children }
}

/** Each runtime's whole process tree, largest first; a runtime with no known pid is skipped. */
export function sessionMemory(
  processes: readonly HostProcess[],
  runtimes: readonly Pick<RunningRuntime, 'pid' | 'provider'>[],
): SessionMemory[] {
  const { treeBytes, byPid } = memoryUnder(processes)
  const totals = new Map<string, number>()

  for (const runtime of runtimes) {
    if (!runtime.pid || !byPid.has(runtime.pid)) continue
    const label = runtime.provider ?? 'claude-code'

    totals.set(label, (totals.get(label) ?? 0) + treeBytes(runtime.pid))
  }

  return [...totals]
    .map(([label, bytes]) => ({ label, bytes }))
    .filter((entry) => entry.bytes > 0)
    .toSorted((a, b) => b.bytes - a.bytes)
    .slice(0, MAX_SESSIONS)
}

/** The last reading, refreshed in the background once it is older than the interval. */
export function sessionMemoryReader(
  runtimes: () => readonly Pick<RunningRuntime, 'pid' | 'provider'>[],
  list: () => Promise<HostProcess[]> = listHostProcesses,
  now: () => number = Date.now,
) {
  let last: { at: number; value: SessionMemory[] } | undefined
  let pending = false

  return (): SessionMemory[] | undefined => {
    if (!pending && (!last || now() - last.at >= SESSION_MEMORY_EVERY_MS)) {
      pending = true
      void list()
        .then((processes) => {
          last = { at: now(), value: sessionMemory(processes, runtimes()) }
        })
        .catch(() => {
          last = { at: now(), value: [] }
        })
        .finally(() => {
          pending = false
        })
    }

    return last?.value
  }
}
