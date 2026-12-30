import { selectScope } from '../../app/workspace/store/workspaceState.ts'

import type { WorkspaceState } from '../../app/workspace/store/workspaceState'

/** Shows the team the window was left in, if it is among the kept ones. Drops nothing. */
export function showKeptTeams(state: WorkspaceState, teamIds: readonly string[]): WorkspaceState {
  const next = { ...state, teamsKnown: true }
  const shown = selectScope(next)?.teamId

  return !state.teamsKnown && shown && teamIds.includes(shown) ? next : state
}
