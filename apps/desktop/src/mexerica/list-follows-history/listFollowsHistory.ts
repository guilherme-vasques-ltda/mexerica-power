import { selectMainPageTab, selectScope } from '../../app/workspace/store/workspaceState.ts'
import { leaveInboxList, setSidebarMode } from '../../components/sidebar/sidebarModeStore.ts'

import type { WorkspaceState } from '../../app/workspace/store/workspaceState'

/**
 * Back and Forward change the main pane only. The Inbox brings its list with it, and the start
 * screen is chosen by the list beside it, so these two places bring theirs back.
 */
export function listFollowsHistory(state: WorkspaceState) {
  const teamId = selectScope(state)?.teamId

  if (!teamId) return
  if (!state.mainPageOpen) {
    if (!state.sessionId) leaveInboxList(teamId)
  } else if (selectMainPageTab(state)?.active === 'team.inbox') setSidebarMode(teamId, 2)
}
