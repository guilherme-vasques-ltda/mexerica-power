import {
  beginCatalogConnection,
  catalogFlowInWindow,
  completeCatalogConnectionUrl,
  forgetCatalogConnection,
  isCatalogConnectionUrl,
} from './composio-connections.ts'

import type { ConnectWindowOutcome } from './connect-window.ts'
import type { CatalogConnectionResult } from '../../src/mexerica/composio/contract.ts'

/**
 * Runs a Mexerica Plugins flow in a window over the app. Only the window's own return link (this
 * flow's state) finishes it; the same link from the browser does nothing while the window is open.
 * Closing the window, or one that fails, ends the flow. "Open in browser" hands the flow's first
 * link to the browser and lets its return finish the flow there (`in_browser`).
 */
export async function connectCatalogInWindow(
  teamId: string,
  toolkit: string,
  open: (url: string, isReturn: (url: string) => boolean) => Promise<ConnectWindowOutcome>,
  openBrowser: (url: string) => Promise<void>,
): Promise<CatalogConnectionResult> {
  const { state, url } = await beginCatalogConnection(teamId, toolkit)
  const isReturn = (next: string) =>
    isCatalogConnectionUrl(next) && URL.parse(next)?.searchParams.get('state') === state
  let outcome: ConnectWindowOutcome = null

  catalogFlowInWindow(state, true)
  try {
    outcome = await open(url, isReturn)
    if (outcome && 'browser' in outcome) {
      catalogFlowInWindow(state, false)
      await openBrowser(url)

      return { state, teamId, error: 'in_browser' }
    }
  } catch (err) {
    outcome = null
    throw err
  } finally {
    if (!outcome || ('returned' in outcome && !isReturn(outcome.returned)))
      forgetCatalogConnection(state)
  }
  const own =
    outcome && 'returned' in outcome && isReturn(outcome.returned) ? outcome.returned : null
  const result = own ? await completeCatalogConnectionUrl(own, true) : null

  return result ?? { state, teamId, error: own ? 'complete_failed' : 'access_denied' }
}
