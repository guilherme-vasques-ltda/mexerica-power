// MEP-2978: with the memory full and nothing at rest left to close, the conversation that uses the
// most of it ends, one at a time, instead of all of them. Its agent process goes, its history stays.
import { memoryUnder } from './sessions.ts'

import type { RunningRuntime } from '../../local-runtime/controller-types.ts'
import type { HostProcess } from '../../local-runtime/memory-protection-host.ts'

export async function endConversations({
  processes,
  runtimes,
  end,
  percent,
  enough,
  reread,
}: {
  processes: readonly HostProcess[]
  runtimes: readonly RunningRuntime[]
  /** False when the runtime is too old, or the conversation could not come back. */
  end: (runtime: RunningRuntime, pid: number) => Promise<boolean>
  percent: number
  enough: (percent: number | null) => boolean
  reread: () => Promise<number | null>
}): Promise<{ percent: number | null; ended: number }> {
  const { treeBytes, children } = memoryUnder(processes)
  // Each conversation has its own agent process, right under its runtime.
  const largest = runtimes
    .flatMap((runtime) =>
      (runtime.pid ? (children.get(runtime.pid) ?? []) : []).map(({ pid }) => ({
        runtime,
        pid,
        bytes: treeBytes(pid),
      })),
    )
    .toSorted((a, b) => b.bytes - a.bytes)
  let left: number | null = percent
  let ended = 0

  for (const { runtime, pid } of largest) {
    if (enough(left)) break
    if (!(await end(runtime, pid).catch(() => false))) continue
    ended++
    left = await reread()
  }

  return { percent: left, ended }
}
