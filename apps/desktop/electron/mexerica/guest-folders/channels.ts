import { guestFoldersPath } from '../../../shared/mexerica/guest-folders.ts'
import { callJson } from '../../agent/http.ts'
import { handler } from '../../main/project-workspace-ipc.ts'
import { requireUuid } from '../../project-workspaces/paths.ts'
import { queue } from '../../project-workspaces/worktree-status.ts'

import { guestView } from './view.ts'

import type { Worktrees } from '../../project-workspaces/worktrees.ts'

const PUBLISH_TIMEOUT_MS = 30_000

/** Only the copy of one conversation: never a plan's copy nor one of several repositories. */
async function read(store: Worktrees, id: unknown) {
  const record = store.get(requireUuid(id))

  if (!record.sessionId || record.forPlan || record.setId)
    throw new Error('This copy cannot be shared')
  const view = await queue.run('status', async () => {
    if (record.state === 'ready') await store.checked(record)

    return guestView(record)
  })

  return { sessionId: record.sessionId, view }
}

export const guestFolderCopyChannels = {
  'project-workspaces:guest-preview': handler(
    'project-workspaces:guest-preview',
    async ({ store }, { id }) => (await read(store, id)).view,
  ),
  'project-workspaces:guest-publish': handler(
    'project-workspaces:guest-publish',
    async ({ store, account, teamId, guard }, { id, digest }) => {
      const { sessionId, view } = await read(store, id)

      // Only the version the owner saw leaves this computer.
      if (view.state !== 'ready' || view.digest !== digest) return { state: 'changed' as const }
      guard()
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
