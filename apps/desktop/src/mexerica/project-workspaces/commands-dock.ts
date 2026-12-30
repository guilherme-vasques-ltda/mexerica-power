// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createContext } from 'react'

import { createWorkspaceTab } from '../../app/workspaceTabFactory.ts'
import { t } from '../../i18n/index.ts'

import type { WorkspaceActions } from '../../app/workspace/store/workspaceStore.ts'
import type { CommandContext } from './contract.ts'

export const ProjectCommandsDock = createContext<((context: CommandContext) => void) | null>(null)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

export function isTurnChanges(value: unknown): value is { worktreeId: string } {
  if (typeof value !== 'object' || value === null) return false
  const worktreeId = (value as { worktreeId?: unknown }).worktreeId

  return typeof worktreeId === 'string' && UUID.test(worktreeId)
}

export function openTurnChanges(
  actions: WorkspaceActions,
  teamId: string,
  { worktreeId }: { worktreeId: string },
  sessionId?: string,
) {
  const tab = {
    ...createWorkspaceTab(teamId),
    active: 'team.turn-changes',
    turnChanges: { worktreeId },
    restoredTitle: t('What the Bot changed'),
  }

  if (sessionId) actions.openTabInSession(sessionId, tab, { openDock: true })
  else actions.openTab(tab, { openDock: true })
}
