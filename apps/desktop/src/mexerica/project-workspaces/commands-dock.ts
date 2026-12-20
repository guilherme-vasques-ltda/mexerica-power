// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createContext } from 'react'

import { createWorkspaceTab } from '../../app/workspaceTabFactory.ts'
import { t } from '../../i18n/index.ts'

import type { WorkspaceActions } from '../../app/workspace/store/workspaceStore.ts'
import type { CommandContext } from './contract.ts'

export const ProjectCommandsDock = createContext<((context: CommandContext) => void) | null>(null)

export function openProjectCommands(
  actions: WorkspaceActions,
  teamId: string,
  context: CommandContext,
) {
  actions.openTab(
    {
      ...createWorkspaceTab(teamId),
      active: 'team.project-commands',
      projectCommands: context,
      restoredTitle: t('Project commands'),
    },
    { openDock: true },
  )
}
