// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import path from 'node:path'

import { buildAtlasError } from '../atlas/error.ts'
import { requireUuid } from '../project-workspaces/paths.ts'
import {
  maintainWorktree,
  requireNewConversation,
  verifyRuntime,
} from '../project-workspaces/service.ts'
import { SetActionStopped } from '../project-workspaces/worktree-set-actions.ts'

import { t } from './i18n.ts'
import { confirm, handler } from './project-workspace-ipc.ts'
import {
  aheadSummary,
  changedSummary,
  ignoredSummary,
  plainSet,
} from './project-workspace-plain.ts'

export const projectWorkspaceSetChannels = {
  'project-workspaces:repositories': handler(
    'project-workspaces:repositories',
    async ({ store }, { path: folder }) => {
      if (typeof folder !== 'string') throw new Error('Invalid project path')
      const project = await store.findProject(folder)

      return project ? store.projectRepositories(project.id) : []
    },
  ),
  'project-workspaces:create-set': handler(
    'project-workspaces:create-set',
    async ({ account, teamId, guard, store }, input) => {
      await verifyRuntime(account, teamId, input.runtimeId)
      await requireNewConversation(account, teamId, input.sessionId)
      guard()

      return plainSet(await store.createSetInFolder(input, guard))
    },
  ),
  'project-workspaces:sets': handler('project-workspaces:sets', ({ store }) =>
    store.listSets().map(plainSet),
  ),
  'project-workspaces:set-status': handler(
    'project-workspaces:set-status',
    async ({ store }, { id }) => {
      requireUuid(id)
      const status = await store.setStatus(id)

      return { ...status, set: plainSet(status.set) }
    },
  ),
  'project-workspaces:set-action': handler(
    'project-workspaces:set-action',
    async ({ account, teamId, event, store, guard }, { id, action }) => {
      const requested: unknown = action

      if (requested !== 'complete' && requested !== 'discard')
        throw new Error('Invalid workspace set action')

      return store
        .setAction(
          id,
          requested,
          async (statuses) => {
            const summary = statuses
              .map(({ record, status }) => {
                const name = path.basename(record.sourceRoot)
                const changed = changedSummary(status.staged + status.modified + status.untracked)

                const ignored = ignoredSummary(status.ignored)

                const parts = [
                  changed,
                  aheadSummary(status.ahead),
                  ignored,
                  record.branch,
                  record.worktreeRoot,
                ]

                return `${name}: ${parts.filter(Boolean).join(' · ')}`
              })
              .join('\n')
            const title =
              requested === 'complete'
                ? t('Finish the isolated copy?')
                : t('Discard the isolated copy and its files?')

            return confirm(event, title, summary, t('Confirm'))
          },
          guard,
          (record, destination, operation) =>
            maintainWorktree(
              account,
              teamId,
              record,
              destination,
              (commands, terminals) =>
                confirm(
                  event,
                  t('Stop workspace processes?'),
                  t('{commands} commands and {terminals} terminals are using these directories.', {
                    commands,
                    terminals,
                  }),
                  t('Stop'),
                ),
              operation,
            ),
        )
        .catch((error: unknown) => {
          if (error instanceof SetActionStopped)
            throw buildAtlasError(
              error.names.length
                ? t('Some folders were already removed: {names}. The others are still here.', {
                    names: error.names.join(', '),
                  })
                : t('Nothing was changed. One of the folders cannot be removed right now.'),
              'workspace_set_stopped',
            )
          throw error
        })
    },
  ),
}
