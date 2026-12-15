// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { watchProjectCommands } from '../project-workspaces/command-events.ts'
import { projectCommands } from '../project-workspaces/command-service.ts'
import { projectScope } from '../project-workspaces/service.ts'

import { t } from './i18n.ts'
import { confirm, handler } from './project-workspace-ipc.ts'

import type { WorkspaceChannel } from '../../src/mexerica/project-workspaces/contract.ts'

export const projectCommandChannels = {
  'project-commands:subscribe': handler(
    'project-commands:subscribe',
    ({ contents, teamId, account, guard }) => {
      guard()
      watchProjectCommands(contents, projectScope(account, teamId), teamId, account.signal)

      return true
    },
  ),
  'project-commands:list': commandHandler('project-commands:list', 'list'),
  'project-commands:save': commandHandler('project-commands:save', 'save'),
  'project-commands:delete': commandHandler('project-commands:delete', 'delete'),
  'project-commands:revoke': commandHandler('project-commands:revoke', 'revoke'),
  'project-commands:activate': commandHandler('project-commands:activate', 'activate'),
  'project-commands:start': commandHandler('project-commands:start', 'start'),
  'project-commands:stop': commandHandler('project-commands:stop', 'stop'),
  'project-commands:restart': commandHandler('project-commands:restart', 'restart'),
  'project-commands:output': commandHandler('project-commands:output', 'output'),
}

function commandHandler<
  K extends Exclude<
    Extract<WorkspaceChannel, `project-commands:${string}`>,
    'project-commands:subscribe'
  >,
>(channel: K, action: Parameters<typeof projectCommands>[3]['action']) {
  return handler(channel, ({ event, account, teamId, guard }, input) =>
    projectCommands(
      account,
      teamId,
      input,
      { ...input, action } as Parameters<typeof projectCommands>[3],
      guard,
      (intent, details) => {
        if (intent === 'auto')
          return confirm(
            event,
            t('Allow automatic commands in this worktree?'),
            details,
            t('Authorize'),
          )
        if (intent === 'revoke')
          return confirm(
            event,
            t('Stop commands and revoke this project authorization?'),
            details,
            t('Revoke'),
          )
        if (intent === 'delete')
          return confirm(event, t('Stop and delete this project command?'), details, t('Delete'))

        return confirm(
          event,
          t('Authorize project command'),
          t(
            'This command can run code from the project. Approve only commands and projects you trust.\n\n{command}',
            { command: details },
          ),
          t('Authorize'),
        )
      },
    ),
  )
}
