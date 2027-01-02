import {
  beginCatalogConnection,
  catalogFlowInWindow,
  completeCatalogConnectionUrl,
  forgetCatalogConnection,
  isCatalogConnectionUrl,
} from './composio-connections.ts'

import type { ConnectWindowOutcome } from './connect-window.ts'
import type { CatalogConnectionResult } from '../../src/mexerica/composio/contract.ts'

const BROWSER_WAIT_MS = 10 * 60 * 1000

/**
 * Runs a Mexerica Plugins flow in a window over the app. Only the window's own return link (this
 * flow's state) finishes it; the same link from the browser does nothing while the window is open.
 * Closing the window, or one that fails, ends the flow. "Open in browser" hands the flow's first
 * link to the browser and waits, here in main, for that flow's own return (any other flow's result
 * is not its), so each card gets its own; a browser that never comes back ends it in ten minutes.
 */
export async function connectCatalogInWindow(
  teamId: string,
  toolkit: string,
  open: (url: string, isReturn: (url: string) => boolean) => Promise<ConnectWindowOutcome>,
  openBrowser: (url: string) => Promise<void>,
  reconnect?: string,
  space?: 'team',
): Promise<CatalogConnectionResult> {
  const { state, url } = await beginCatalogConnection(
    teamId,
    toolkit,
    reconnect,
    undefined,
    space,
    space === 'team' ? true : undefined,
  )
  const isReturn = (next: string) =>
    isCatalogConnectionUrl(next) && URL.parse(next)?.searchParams.get('state') === state
  let outcome: ConnectWindowOutcome = null

  catalogFlowInWindow(state, true)
  try {
    outcome = await open(url, isReturn)
    if (outcome && 'browser' in outcome) {
      let settle: (result: CatalogConnectionResult) => void = () => {}
      const returned = new Promise<CatalogConnectionResult>((resolve) => {
        const timer = setTimeout(() => {
          forgetCatalogConnection(state)
          resolve({ state, teamId, error: 'access_denied' })
        }, BROWSER_WAIT_MS)

        timer.unref?.()

        settle = (result) => {
          clearTimeout(timer)
          resolve(result)
        }
      })

      catalogFlowInWindow(state, false, (result) => settle(result))
      await openBrowser(url)

      return await returned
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
