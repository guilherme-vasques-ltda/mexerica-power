import { isWebUrl, parseUrl } from '../shared/protocol'

/**
 * The pages the person took over, kept on this computer while they hold them. Chrome clears its
 * session storage when it closes and when the extension updates, and after a restart a tab comes
 * back with another id: the address is what tells which one it was.
 */
const KEY = 'mexerica.heldPages'
/** The other tabs of a restored window may still be arriving after the first one that matches. */
const ARRIVING_MS = 60_000

export type HeldPage = { sessionKey: string; url: string }
type WaitingPage = HeldPage & { foundAt?: number }
type Saved = { tabs: Record<string, HeldPage>; waiting: WaitingPage[] }

let written = ''

const isExpected = ({ foundAt }: WaitingPage) => !foundAt || Date.now() - foundAt < ARRIVING_MS

export async function loadHeldPages(): Promise<Saved> {
  const raw = await chrome.storage.local.get(KEY)
  const saved = raw[KEY] as Partial<Saved> | undefined

  return { tabs: saved?.tabs ?? {}, waiting: saved?.waiting ?? [] }
}

export async function saveHeldPages(
  tabs: ReadonlyMap<number, HeldPage>,
  waiting: readonly WaitingPage[],
): Promise<void> {
  const saved = { tabs: Object.fromEntries(tabs), waiting: waiting.filter(isExpected) }
  const next = JSON.stringify(saved)

  if (next === written) return
  await chrome.storage.local.set({ [KEY]: saved })
  written = next
}

/** The address of a tab that may be recognized later. Private windows never leave a trace. */
export function pageOf(tab: chrome.tabs.Tab): string | undefined {
  const url = tab.pendingUrl || tab.url

  return !tab.incognito && isWebUrl(url) ? url : undefined
}

export const siteOf = (url: string) => parseUrl(url)?.origin

/** Finds a page that comes back in a tab opened after the start. */
export function claimPage(waiting: WaitingPage[], url: string): HeldPage | undefined {
  const page = waiting.find((item) => item.url === url && isExpected(item))

  if (page) page.foundAt ??= Date.now()

  return page
}

/**
 * Finds the pages among the tabs that came back with Chrome. A page that asked to sign in again is
 * at another address of the same site, so without an exact match every tab of that site is held.
 */
export function claimRestored(
  waiting: WaitingPage[],
  tabs: readonly chrome.tabs.Tab[],
): Map<number, HeldPage> {
  const claimed = new Map<number, HeldPage>()
  const claim = ({ sessionKey }: WaitingPage, matches: (url: string) => boolean) => {
    let found = false

    for (const tab of tabs) {
      const url = pageOf(tab)

      if (tab.id === undefined || !url || claimed.has(tab.id) || !matches(url)) continue
      claimed.set(tab.id, { sessionKey, url })
      found = true
    }

    return found
  }
  const moved = waiting.filter((item) => {
    const found = claim(item, (url) => url === item.url)

    if (found) item.foundAt = Date.now()

    return !found
  })

  // Only after every page found its own address may one stand for its whole site.
  for (const item of moved) claim(item, (url) => siteOf(url) === siteOf(item.url))

  return claimed
}
