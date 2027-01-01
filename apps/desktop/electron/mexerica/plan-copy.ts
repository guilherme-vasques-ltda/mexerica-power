import { mutateGit } from '../project-workspaces/git.ts'
import { releaseConversation } from '../project-workspaces/registry.ts'
import { conversation, maintainWorktree } from '../project-workspaces/service.ts'
import { worktreeAction } from '../project-workspaces/worktree-actions.ts'

import type { worktreesFor } from '../project-workspaces/service.ts'

type Account = Parameters<typeof conversation>[0]

/**
 * Removes the copy a plan was made in and its branch, with no question: nothing in it is the
 * person's. Only once the server says the conversation works elsewhere.
 */
export async function removePlanCopy({
  account,
  teamId,
  guard,
  store,
  sessionId,
}: {
  account: Account
  teamId: string
  guard: () => void
  store: ReturnType<typeof worktreesFor>
  sessionId: string
}): Promise<boolean> {
  const record = store.binding(sessionId)

  if (!record) return false
  const { workspace, isOwner } = await conversation(account, teamId, sessionId)

  if (isOwner !== true || !workspace || workspace.path === record.workspacePath) return false
  // Before the removal, which may fail: a conversation tied to its copy could not run anywhere else.
  store.registry.update((data) => {
    releaseConversation(data, sessionId)
  })
  const removed = await worktreeAction(
    store,
    record.id,
    'discard',
    () => Promise.resolve(true),
    guard,
    (_, destination, operation) =>
      maintainWorktree(
        account,
        teamId,
        record,
        destination,
        () => Promise.resolve(true),
        operation,
      ),
  )

  if (removed)
    await mutateGit(record.sourceRoot, ['branch', '-D', '--', record.branch], guard).catch(() => {})

  return removed
}
