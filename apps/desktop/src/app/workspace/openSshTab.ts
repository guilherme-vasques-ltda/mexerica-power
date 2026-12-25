import { api } from '../../api'
import { emptyNavigation } from '../../lib/appRoutes'
import { createWorkspaceTabFromNavigation } from '../workspaceTabFactory'

import type { Scope } from '../../types'
import type { WorkspaceTabState } from '../workspaceTabState'
import type { SshTabContext } from './sshTabContext'

type SshTerminal = NonNullable<WorkspaceTabState['sshTerminal']>

/** Shows the session `start` opens in its tab, or why it failed; one that outlives the tab is closed. */
export function attachSshSession(
  { closedSshTabsRef, updateTab }: Pick<SshTabContext, 'closedSshTabsRef' | 'updateTab'>,
  tabId: string,
  start: Promise<{ id: string }>,
) {
  const patch = (next: Partial<SshTerminal>) =>
    updateTab(tabId, (cur) =>
      cur.sshTerminal ? { ...cur, sshTerminal: { ...cur.sshTerminal, ...next } } : cur,
    )

  start
    .then((session) => {
      if (closedSshTabsRef.current.has(tabId)) {
        closedSshTabsRef.current.delete(tabId)
        void api.sshTerminalClose(session.id)

        return
      }
      patch({ sessionId: session.id, status: 'connected', error: null })
    })
    .catch((e: unknown) => {
      if (closedSshTabsRef.current.has(tabId)) {
        closedSshTabsRef.current.delete(tabId)

        return
      }
      patch({ status: 'error', error: String(e instanceof Error ? e.message : e) })
    })
}

/** Opens a terminal tab on `page`, connecting to `host` through `start`. */
export function openSshTab(
  ctx: SshTabContext,
  page: { scope: Scope; active: string },
  host: Pick<SshTerminal, 'instanceName' | 'region' | 'publicIp' | 'username'>,
  start: () => Promise<{ id: string }>,
) {
  const tab = createWorkspaceTabFromNavigation(emptyNavigation(page.scope, page.active))

  ctx.setError(null)
  ctx.openTab({
    ...tab,
    sshTerminal: { ...host, sessionId: null, status: 'connecting', error: null },
  })
  attachSshSession(ctx, tab.id, start())
}
