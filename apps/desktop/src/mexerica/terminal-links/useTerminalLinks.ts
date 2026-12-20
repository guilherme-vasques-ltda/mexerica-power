import { useEffect } from 'react'

import { api } from '../../api'

import { terminalLinkNavigation } from './terminalLinks.ts'

import type { WorkspaceState } from '../../app/workspace/store/workspaceState.ts'
import type { WorkspaceActions } from '../../app/workspace/store/workspaceStore.ts'

/** Opens links a local terminal sends in the conversation's browser, after its terminal tab. */
export function useTerminalLinks(
  store: { getState: () => WorkspaceState },
  actions: Pick<WorkspaceActions, 'openTabInSession'>,
): void {
  useEffect(
    () =>
      api.onLocalTerminalOpenUrl((event) => {
        const open = terminalLinkNavigation(store.getState(), event)

        if (open)
          actions.openTabInSession(open.sessionId, open.tab, {
            afterTabId: open.afterTabId,
            openDock: true,
          })
      }),
    [actions, store],
  )
}
