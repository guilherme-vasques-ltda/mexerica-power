import { selectScope } from '../../app/workspace/store/workspaceState.ts'

import type { WorkspaceStore } from '../../app/workspace/store/workspaceStore'

/** The chat and team a pane shows; nothing for one gone or on its main page. */
export function shownInPane(store: WorkspaceStore | undefined) {
  const state = store?.getState()

  if (!state || state.mainPageOpen) return

  return { sessionId: state.sessionId, teamId: selectScope(state)?.teamId }
}
