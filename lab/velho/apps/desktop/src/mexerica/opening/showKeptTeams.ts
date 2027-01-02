import { selectScope, teamScopeOf } from '../../app/workspace/store/workspaceState.ts'

import type { WorkspaceState } from '../../app/workspace/store/workspaceState'

/**
 * Shows the team the window was left in, if it is among the kept ones; a window with none yet
 * shows the first of them. Drops nothing.
 */
export function showKeptTeams(state: WorkspaceState, teamIds: readonly string[]): WorkspaceState {
  if (state.teamsKnown) return state
  const next = { ...state, teamsKnown: true }
  const shown = selectScope(next)?.teamId
  const first = teamIds[0]

  if (shown) return teamIds.includes(shown) ? next : state

  return first ? { ...next, teamScope: teamScopeOf(first) } : state
}
