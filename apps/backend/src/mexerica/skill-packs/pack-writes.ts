// Writing a pack's skills: under their locks, with the provenance record
// taken before the write and settled after it, even when the write fails.
import { randomUUID } from 'node:crypto'

import { PACK_LOCK_MS, skillsBusy } from './locks'

import type { Locks } from './locks'
import type { PackOrigin, Provenance } from './provenance'

type WriteDeps = {
  origins: (scope: string) => Promise<PackOrigin[]>
  provenance: Provenance
  locks: Locks
}

/** Runs `write` holding the named skills' locks; refuses when someone else holds one. */
export async function withSkillLocks<T>(
  scope: string,
  names: string[],
  deps: Pick<WriteDeps, 'locks'>,
  write: () => Promise<T>,
): Promise<T> {
  const owner = `pack:${randomUUID()}`

  if (!(await deps.locks.acquire(scope, names, owner, PACK_LOCK_MS))) throw skillsBusy()
  try {
    return await write()
  } finally {
    await deps.locks.release(scope, names, owner)
  }
}

/**
 * Writes the named skills, each to its commit, as the pack's. A skill written
 * now at its commit is the pack's; any other keeps the mark it had.
 */
export function writeAsPack<T>(
  scope: string,
  packId: string,
  commits: Record<string, string>,
  deps: WriteDeps,
  write: () => Promise<T>,
): Promise<T> {
  const names = Object.keys(commits)

  return withSkillLocks(scope, names, deps, async () => {
    const since = new Date()
    const op = { opId: randomUUID(), since, until: new Date(since.getTime() + PACK_LOCK_MS) }

    await deps.provenance.begin(scope, packId, op, commits, await deps.origins(scope))
    try {
      return await write()
    } finally {
      await deps.provenance.finish(scope, op.opId, names, await deps.origins(scope))
    }
  })
}
