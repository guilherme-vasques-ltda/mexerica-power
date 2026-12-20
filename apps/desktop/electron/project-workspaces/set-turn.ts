// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { isInside, setRootPath } from './paths.ts'

import type { WorkspaceSetRecord } from './registry.ts'
import type { Worktrees } from './worktrees.ts'

export async function validateSetTurn(
  store: Worktrees,
  set: WorkspaceSetRecord,
  requested: string | undefined,
  runtimeId: string | undefined,
  activeMaintenance: ReadonlySet<string>,
) {
  const stored = (store.registry.read().sets ?? []).find((entry) => entry.id === set.id)

  if (
    set.closedAt !== undefined ||
    !stored ||
    stored.closedAt !== undefined ||
    stored.members.length !== set.members.length ||
    stored.root !== setRootPath(store.directory, set.id) ||
    set.members.some((member) => member.setId !== set.id || member.sessionId !== set.sessionId) ||
    set.root !== setRootPath(store.directory, set.id) ||
    (runtimeId && runtimeId !== set.runtimeId) ||
    (requested && requested !== set.root)
  )
    throw new Error('Conversation worktree is unavailable')
  for (const member of set.members) {
    if (member.state !== 'ready' || activeMaintenance.has(member.worktreeRoot))
      throw new Error('Conversation worktree is unavailable')
    try {
      await store.effective(member.id)
    } catch {
      throw new Error('Conversation worktree is unavailable')
    }
  }
  for (const member of set.members) {
    if (activeMaintenance.has(member.worktreeRoot))
      throw new Error('Worktree maintenance in progress')
  }
}

export async function assertUnboundRequest(directory: string, requested: string | undefined) {
  if (!requested) return
  const managed = path.dirname(directory)
  const resolved = path.resolve(requested)
  const canonical = await realpath(resolved).catch(() => resolved)

  if (isInside(managed, resolved) || isInside(managed, canonical))
    throw new Error('Unbound worktree')
}
