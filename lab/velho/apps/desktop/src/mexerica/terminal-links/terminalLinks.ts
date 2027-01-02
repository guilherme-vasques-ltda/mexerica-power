import { terminalBrowserUrl } from '../../../shared/mexerica/terminal-links.ts'
import { selectTabLocation } from '../../app/workspace/store/workspaceState.ts'
import { createWorkspaceTabFromNavigation } from '../../app/workspaceTabFactory.ts'
import { navigationFromAppPath } from '../../lib/appRoutes.ts'

import type { WorkspaceState } from '../../app/workspace/store/workspaceState.ts'
import type { WorkspaceTabState } from '../../app/workspaceTabState.ts'

export type TerminalLinkOpen = {
  sessionId: string
  afterTabId: string
  tab: WorkspaceTabState
}

/** The browser tab a terminal link opens, after its terminal tab, or null when it cannot open. */
export function terminalLinkNavigation(
  state: WorkspaceState,
  event: { id: string; url: string },
): TerminalLinkOpen | null {
  const url = terminalBrowserUrl(event.url)

  if (!url) return null
  const location = selectTabLocation(state, event.id)

  if (location?.tab.active !== 'team.terminal') return null
  const teamId = location.tab.scope.teamId
  const query = new URLSearchParams({ url })
  const navigation = navigationFromAppPath(
    `/teams/${encodeURIComponent(teamId)}/browser?${query.toString()}`,
  )

  if (navigation?.scope.teamId !== teamId) return null

  return {
    sessionId: location.sessionKey,
    afterTabId: event.id,
    tab: createWorkspaceTabFromNavigation(navigation),
  }
}
