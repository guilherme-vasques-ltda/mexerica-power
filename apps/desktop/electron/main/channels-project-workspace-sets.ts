// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { removalFolderName } from '../../shared/mexerica/workspace-set-removal.ts'
import { requireUuid, setRootPath } from '../project-workspaces/paths.ts'
import {
  maintainWorktree,
  requireNewConversation,
  verifyRuntime,
} from '../project-workspaces/service.ts'

import { t } from './i18n.ts'
import { confirmWorktreeRemoval } from './mexerica/confirm-worktree-removal.ts'
import { confirm, handler } from './project-workspace-ipc.ts'
import { aheadSummary, changedSummary, plainSet } from './project-workspace-plain.ts'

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
    async (ctx, { id, action }) => {
      const { account, teamId, event, store, guard } = ctx
      const requested: unknown = action

      if (requested !== 'complete' && requested !== 'discard')
        throw new Error('Invalid workspace set action')

      return store.setAction(
        id,
        requested,
        async (statuses) => {
          const summary = statuses
            .map(({ record, status }) => {
              const name = removalFolderName(record)
              const changed = changedSummary(status.staged + status.modified + status.untracked)

              return `${name}: ${changed} · ${aheadSummary(status.ahead)}`
            })
            .join('\n')
          const title =
            requested === 'complete'
              ? t('Finish the isolated copy?')
              : t('Discard the isolated copy and its files?')

          return confirmWorktreeRemoval(
            ctx,
            title,
            summary,
            statuses,
            setRootPath(store.directory, id),
          )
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
    },
  ),
}
