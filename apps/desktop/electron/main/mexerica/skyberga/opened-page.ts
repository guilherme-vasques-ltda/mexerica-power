// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { showsSite } from './live-open-url.ts'
import { watchFor } from './step-evidence.ts'
import { otherTab } from './step-tab.ts'

import type { AxSnapshot } from './ax-resolver.ts'
import type { Opening } from './surface-probe.ts'

/** Whether the page in front is at the address opened, and whether it loaded after that. */
export type PageOpened = { at: boolean; isNew: boolean }
/** Null where nobody can tell one page from another. */
export type AskPage = (opening: Opening, signal: AbortSignal) => Promise<PageOpened | null>

/**
 * Follows an address from just before it is opened until its page is in front. A browser may go to a
 * tab that had the address already, and only then load it again: what is done on the page before that
 * would be lost. Where nobody says which page is new, the site and the number of the tab do.
 */
export async function openedPage(
  url: string,
  look: () => Promise<AxSnapshot | null>,
  ask: AskPage | undefined,
  signal: AbortSignal,
) {
  const asks = async (opened: boolean) =>
    (await ask?.({ url: new URL(url).href, opened }, signal)) ?? null
  const [before] = await Promise.all([look(), asks(false)])
  let arrived = false

  async function shows(was: AxSnapshot | null) {
    const page = await asks(true)

    if (page) return page.isNew && (page.at || showsSite(await look(), url))
    const now = await look()

    return showsSite(now, url) && (!showsSite(was, url) || otherTab(was?.tab, now?.tab, true))
  }

  return {
    /** A page of that site was there already. */
    hadSite: showsSite(before, url),
    came: async () => {
      arrived = await shows(before)

      return arrived
    },
    /** Once the window or its title changed: that may be the tab alone, with its page still to load. */
    settles: async (watch: { watchMs: number; pollMs: number }) =>
      arrived ||
      (await watchFor(async () => (await shows(null)) || null, signal, watch)) ||
      (!showsSite(before, url) && showsSite(await look(), url)),
  }
}
