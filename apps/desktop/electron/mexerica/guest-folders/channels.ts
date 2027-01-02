import { guestFoldersPath } from '../../../shared/mexerica/guest-folders.ts'
import { callJson } from '../../agent/http.ts'
import { handler } from '../../main/project-workspace-ipc.ts'
import { requireUuid } from '../../project-workspaces/paths.ts'
import { queue } from '../../project-workspaces/worktree-status.ts'

import { guestView } from './view.ts'

import type { Worktrees } from '../../project-workspaces/worktrees.ts'

const PUBLISH_TIMEOUT_MS = 30_000

/** Whether the copy still belongs to the conversation the window shows. */
function boundTo(store: Worktrees, id: unknown, sessionId: unknown) {
  if (typeof sessionId !== 'string' || !sessionId) throw new Error('Unknown conversation')

  return store.get(requireUuid(id)).sessionId === sessionId
}

/**
 * Only the copy of one conversation: never a plan's copy nor one of several repositories. `null`
 * when another window detached it or gave it to another conversation, before or while reading.
 */
async function read(store: Worktrees, id: unknown, sessionId: unknown) {
  const record = store.get(requireUuid(id))

  if (record.forPlan || record.setId) throw new Error('This copy cannot be shared')
  if (!boundTo(store, id, sessionId)) return null
  const view = await queue.run('status', async () => {
    if (record.state === 'ready') await store.checked(record)

    return guestView(record)
  })

  return boundTo(store, id, sessionId) ? view : null
}

const changed = { state: 'changed' as const }

export const guestFolderCopyChannels = {
  'project-workspaces:guest-preview': handler(
    'project-workspaces:guest-preview',
    async ({ store }, { id, sessionId }) => (await read(store, id, sessionId)) ?? changed,
  ),
  'project-workspaces:guest-publish': handler(
    'project-workspaces:guest-publish',
    async ({ store, account, teamId, guard }, { id, sessionId, digest }) => {
      const view = await read(store, id, sessionId)

      // Only the version the owner saw leaves this computer, and only to its conversation.
      if (view?.state !== 'ready' || view.digest !== digest) return changed
      guard()
      if (!boundTo(store, id, sessionId)) return changed
      const answer = await callJson<{ hiddenPaths?: unknown }>(
        'PUT',
        guestFoldersPath(teamId, `/${encodeURIComponent(sessionId)}/version`),
        { files: view.files },
        PUBLISH_TIMEOUT_MS,
        account,
      )
      const hiddenPaths = Array.isArray(answer?.hiddenPaths)
        ? answer.hiddenPaths.filter((item): item is string => typeof item === 'string')
        : []

      return { state: 'published' as const, hiddenPaths }
    },
  ),
}
