// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { recordDiag } from './diagnostics'
import {
  claimPage,
  claimRestored,
  loadHeldPages,
  pageOf,
  saveHeldPages,
  siteOf,
} from './held-pages'
import { conversationOf } from '../shared/protocol'

import type { HeldPage } from './held-pages'
import type { BackgroundMode, ManagedTabInfo } from '../shared/protocol'

const GROUP_COLORS: chrome.tabGroups.ColorEnum[] = [
  'orange',
  'green',
  'yellow',
  'cyan',
  'blue',
  'purple',
]

const SESSION_STORAGE_KEY = 'mexerica.managedTabBuckets'
const PERSON_TABS_KEY = 'mexerica.personTabs'
const DEBUGGER_LINKS_KEY = 'mexerica.debuggerLinksToRelease'

type SessionBucket = {
  color: chrome.tabGroups.ColorEnum
  title: string
  groupId?: number
  windowId?: number
  tabs: Set<number>
}

type PersistedBucket = {
  color: chrome.tabGroups.ColorEnum
  title: string
  groupId?: number
  windowId?: number
  tabs: number[]
}

type PersonTab = { sessionKey: string; confirmed: boolean }

/** Chrome may be closing the window or closing itself, and only then the page has to come back. */
const CLOSING_MS = 10_000

const personTabs = new Map<number, PersonTab>()
const personPages = new Map<number, string>()
const closingPages = new Map<number, HeldPage>()
/** Chrome gives a tab it unloads another number, and may say so before or after the holds load. */
const missingHolds = new Map<number, PersonTab>()
const replacedEarly = new Map<number, number>()
let waitingPages: Awaited<ReturnType<typeof loadHeldPages>>['waiting'] = []
const sessions = new Map<string, SessionBucket>()
const tabOwner = new Map<number, string>()
let colorCursor = 0
let listenersInstalled = false
let notify: ((sessionKey: string) => void) | undefined
let hydrated = false
let hydratePromise: Promise<void> | null = null
let lastWrite = Promise.resolve()

/** This worker's own links, so a storage failure never keeps a known tab from being let go. */
let workerLinks: DebuggerLink[] = []
/** Links a conversation let go of, which storage may still list after a failed write. */
const letGo = new Set<string>()

function sessionStorageArea() {
  const store = chrome.storage.session

  if (!store) throw new Error('Chrome session storage is unavailable.')

  return store
}

function queueSessionWrite<T>(write: () => Promise<T>): Promise<T> {
  const next = lastWrite.then(write)

  lastWrite = next.then(
    () => {},
    () => {},
  )

  return next
}

async function writeBuckets(change?: { tabId: number; value?: PersonTab }): Promise<void> {
  const payload: Record<string, PersistedBucket> = {}

  for (const [key, bucket] of sessions.entries()) {
    if (bucket.tabs.size === 0 && bucket.groupId === undefined && bucket.windowId === undefined) {
      continue
    }
    payload[key] = {
      color: bucket.color,
      title: bucket.title,
      ...(bucket.groupId !== undefined ? { groupId: bucket.groupId } : {}),
      ...(bucket.windowId !== undefined ? { windowId: bucket.windowId } : {}),
      tabs: [...bucket.tabs],
    }
  }
  const held = Object.fromEntries(personTabs)

  if (change) {
    if (change.value) held[change.tabId] = change.value
    else delete held[change.tabId]
  }
  const store = sessionStorageArea()
  const pages = new Map(closingPages)

  for (const [id, { sessionKey }] of Object.entries(held)) {
    const url = personPages.get(Number(id))

    if (url) pages.set(Number(id), { sessionKey, url })
  }
  await saveHeldPages(pages, waitingPages)
  await store.set({ [SESSION_STORAGE_KEY]: payload, [PERSON_TABS_KEY]: held })
  if (change && personTabs.has(change.tabId)) {
    if (change.value) personTabs.set(change.tabId, change.value)
    else release(change.tabId)
  }
}

/** A tab that went away leaves its page for a moment, in case it is Chrome that is closing. */
function keepWhileClosing(tabId: number, page: HeldPage): void {
  closingPages.set(tabId, page)
  setTimeout(() => {
    closingPages.delete(tabId)
    void persistBuckets()
  }, CLOSING_MS)
}

/** Chrome replaced `previousId` with `tabId`: the same page, still with the person. */
function moveHold(previousId: number, tabId: number): void {
  const hold = personTabs.get(previousId) ?? missingHolds.get(previousId)

  if (!hold) return
  const url = personPages.get(previousId) ?? closingPages.get(previousId)?.url

  personTabs.set(tabId, hold)
  if (url) personPages.set(tabId, url)
  release(previousId)
  missingHolds.delete(previousId)
  closingPages.delete(previousId)
  void persistBuckets()
  notify?.(hold.sessionKey)
}

/** The page of a window that just closed, when the person opens it again right away. */
function reopened(url: string): HeldPage | undefined {
  for (const [tabId, page] of closingPages) {
    if (page.url !== url) continue
    closingPages.delete(tabId)

    return page
  }

  return undefined
}

function release(tabId: number): void {
  personTabs.delete(tabId)
  personPages.delete(tabId)
}

function persistBuckets(change?: { tabId: number; value?: PersonTab }): Promise<void> {
  const next = queueSessionWrite(() => writeBuckets(change))

  return change ? next : lastWrite
}

type DebuggerLink = [tabId: number, sessionKey: string]

async function readDebuggerLinks(store: chrome.storage.StorageArea): Promise<DebuggerLink[]> {
  const links = (await store.get(DEBUGGER_LINKS_KEY))[DEBUGGER_LINKS_KEY]

  return Array.isArray(links)
    ? links.filter(
        (link): link is DebuggerLink =>
          Array.isArray(link) &&
          link.length === 2 &&
          Number.isSafeInteger(link[0]) &&
          link[0] > 0 &&
          typeof link[1] === 'string' &&
          link[1].length > 0,
      )
    : []
}

async function knownDebuggerLinks(): Promise<DebuggerLink[]> {
  const stored = await (async () => readDebuggerLinks(sessionStorageArea()))().catch(() => {
    recordDiag('warn', 'Chrome could not read which tabs to let go of.')

    return []
  })

  return [...stored, ...workerLinks].filter(([id, key]) => !letGo.has(`${id} ${key}`))
}

async function dropDebuggerLinks(dropped: (link: DebuggerLink) => boolean): Promise<void> {
  workerLinks = workerLinks.filter((link) => !dropped(link))
  const store = sessionStorageArea()
  const links = await readDebuggerLinks(store)
  const kept = links.filter((link) => !dropped(link))

  if (kept.length !== links.length) await store.set({ [DEBUGGER_LINKS_KEY]: kept })
}

export function rememberDebuggerLink(tabId: number, sessionKey: string): Promise<void> {
  const same = ([id, key]: DebuggerLink) => id === tabId && key === sessionKey

  return queueSessionWrite(async () => {
    const store = sessionStorageArea()
    const links = await readDebuggerLinks(store)

    if (!links.some(same)) {
      await store.set({ [DEBUGGER_LINKS_KEY]: [...links, [tabId, sessionKey]] })
    }
    letGo.delete(`${tabId} ${sessionKey}`)
    if (!workerLinks.some(same)) workerLinks.push([tabId, sessionKey])
  })
}

export function debuggerTabsToRelease(sessionKey?: string): Promise<number[]> {
  return queueSessionWrite(async () => [
    ...new Set(
      (await knownDebuggerLinks())
        .filter(([, key]) => sessionKey === undefined || key === sessionKey)
        .map(([tabId]) => tabId),
    ),
  ])
}

export function canReleaseDebugger(tabId: number, sessionKey?: string): Promise<boolean> {
  if (sessionKey === undefined) return Promise.resolve(true)

  return queueSessionWrite(async () => {
    const links = await knownDebuggerLinks()

    if (!links.some(([id, key]) => id === tabId && key !== sessionKey)) return true
    letGo.add(`${tabId} ${sessionKey}`)
    await dropDebuggerLinks(([id, key]) => id === tabId && key === sessionKey).catch(() => {
      recordDiag('warn', 'Chrome could not update which tabs to let go of.')
    })

    return false
  })
}

export function forgetDebuggerLinks(tabId: number): Promise<void> {
  return queueSessionWrite(() => dropDebuggerLinks(([id]) => id === tabId))
}

export function personHasTab(tabId: number): boolean {
  return personTabs.has(tabId)
}

/** The person may go on from the side panel of another tab, as long as it is the same conversation. */
export function heldBySession(sessionKey: string, tabId: number): boolean {
  const hold = personTabs.get(tabId)

  return hold !== undefined && conversationOf(hold.sessionKey) === conversationOf(sessionKey)
}

/** Taking a tab held in another conversation moves it here, without a moment free in between. */
export function reserveTabForPerson(sessionKey: string, tabId: number, page?: string): boolean {
  if (!hydrated) return false
  if (page) personPages.set(tabId, page)
  if (heldBySession(sessionKey, tabId)) return true
  personTabs.set(tabId, { sessionKey, confirmed: false })
  void persistBuckets()

  return true
}

export async function confirmTabForPerson(sessionKey: string, tabId: number): Promise<boolean> {
  await ensureTabManagerHydrated()
  if (!heldBySession(sessionKey, tabId)) return false
  await persistBuckets({ tabId, value: { sessionKey, confirmed: true } })

  return personTabs.has(tabId)
}

export async function returnTabToAgent(sessionKey: string, tabId: number): Promise<boolean> {
  await ensureTabManagerHydrated()

  if (!personTabs.get(tabId)?.confirmed || !heldBySession(sessionKey, tabId)) return false
  const conversation = conversationOf(sessionKey)
  const owner = tabOwner.get(tabId)

  // The Agent it goes back to is the one of the panel where the person returned it.
  if (owner && owner !== sessionKey) {
    sessions.get(owner)?.tabs.delete(tabId)
    getOrCreateBucket(sessionKey, '').tabs.add(tabId)
    tabOwner.set(tabId, sessionKey)
  }
  const site = siteOf(personPages.get(tabId) ?? '')

  waitingPages = waitingPages.filter(
    (page) => siteOf(page.url) !== site || conversationOf(page.sessionKey) !== conversation,
  )
  await persistBuckets({ tabId })

  return true
}

/** Only Chrome confirming the tab is gone can remove a saved reservation. */
async function lookupTab(tabId: number): Promise<chrome.tabs.Tab | null> {
  try {
    return await chrome.tabs.get(tabId)
  } catch (error) {
    if (error instanceof Error && error.message === `No tab with id: ${tabId}.`) return null
    throw error
  }
}

async function restoreTabManager(): Promise<void> {
  const store = sessionStorageArea()
  const raw = await store.get([SESSION_STORAGE_KEY, PERSON_TABS_KEY])
  const saved = raw[SESSION_STORAGE_KEY] as Record<string, PersistedBucket> | undefined
  const held = raw[PERSON_TABS_KEY] as Record<number, PersonTab> | undefined
  const restoredBuckets = new Map<string, SessionBucket>()
  const restoredOwners = new Map<number, string>()
  const restoredHolds = new Map<number, PersonTab>()
  const pages = await loadHeldPages()
  const restoredPages = new Map<number, string>()

  if (saved && typeof saved === 'object') {
    for (const [sessionKey, item] of Object.entries(saved)) {
      if (!item || !Array.isArray(item.tabs)) continue
      const aliveTabs = new Set<number>()

      for (const tabId of item.tabs) {
        if (typeof tabId !== 'number') continue
        const tab = await lookupTab(tabId)

        if (tab?.id !== undefined) {
          aliveTabs.add(tab.id)
          restoredOwners.set(tab.id, sessionKey)
        }
      }
      if (aliveTabs.size > 0) {
        restoredBuckets.set(sessionKey, {
          color: item.color || 'orange',
          title: item.title || 'Mexerica',
          groupId: item.groupId,
          windowId: item.windowId,
          tabs: aliveTabs,
        })
      }
    }
  }
  for (const [id, item] of Object.entries(held ?? {})) {
    const tabId = Number(id)

    if (!Number.isSafeInteger(tabId) || typeof item?.sessionKey !== 'string') continue
    const tab = await lookupTab(tabId)

    if (!tab) {
      missingHolds.set(tabId, item)
      setTimeout(() => missingHolds.delete(tabId), CLOSING_MS)
      continue
    }
    restoredHolds.set(tabId, item)
    // The page may have moved on while nobody was listening.
    const url = pageOf(tab) ?? pages.tabs[id]?.url

    if (url) restoredPages.set(tabId, url)
  }

  if (held) {
    for (const [id, page] of Object.entries(pages.tabs)) {
      if (!restoredHolds.has(Number(id)) && held[Number(id)]) keepWhileClosing(Number(id), page)
    }
  } else {
    // Chrome or the extension started again: an update keeps the tabs, a restart renumbers them.
    pages.waiting = []
    for (const [id, page] of Object.entries(pages.tabs)) {
      const tab = await lookupTab(Number(id))

      if (tab) {
        restoredHolds.set(Number(id), { sessionKey: page.sessionKey, confirmed: true })
        restoredPages.set(Number(id), pageOf(tab) ?? page.url)
      } else pages.waiting.push(page)
    }
    if (pages.waiting.length > 0) {
      const open = (await chrome.tabs.query({})).filter((tab) => !restoredHolds.has(tab.id ?? -1))

      for (const [id, page] of claimRestored(pages.waiting, open)) {
        restoredHolds.set(id, { sessionKey: page.sessionKey, confirmed: true })
        restoredPages.set(id, page.url)
      }
    }
  }
  // Do not publish partial information or write it back if any part of the load failed.
  for (const [key, bucket] of restoredBuckets) sessions.set(key, bucket)
  for (const [id, key] of restoredOwners) tabOwner.set(id, key)
  for (const [id, hold] of restoredHolds) personTabs.set(id, hold)
  for (const [id, url] of restoredPages) personPages.set(id, url)
  waitingPages = pages.waiting
  hydrated = true
  for (const [previousId, tabId] of replacedEarly) moveHold(previousId, tabId)
  replacedEarly.clear()
  await persistBuckets()
}

/** Restores tab control after a service worker restart. A refused read can be retried. */
export async function ensureTabManagerHydrated(): Promise<void> {
  if (hydratePromise) return hydratePromise
  if (hydrated) return
  hydratePromise = restoreTabManager().finally(() => {
    hydratePromise = null
  })

  return hydratePromise
}

export function installTabManagerListeners(onChange?: (sessionKey: string) => void): void {
  if (listenersInstalled) return
  listenersInstalled = true
  notify = onChange
  chrome.tabs.onCreated.addListener((tab) => {
    void ensureTabManagerHydrated()
      .then(() => {
        const url = pageOf(tab)

        if (tab.id === undefined || !url || personTabs.has(tab.id) || tabOwner.has(tab.id)) return
        const page = claimPage(waitingPages, url) ?? reopened(url)

        if (!page) return
        personTabs.set(tab.id, { sessionKey: page.sessionKey, confirmed: true })
        personPages.set(tab.id, url)
        void persistBuckets()
        onChange?.(page.sessionKey)
      })
      .catch(() => {})
  })
  chrome.tabs.onRemoved.addListener((tabId, info) => {
    void forgetDebuggerLinks(tabId).catch(() => {})
    const owner = tabOwner.get(tabId)

    const heldBy = personTabs.get(tabId)?.sessionKey
    const url = personPages.get(tabId)

    if (heldBy && url && info?.isWindowClosing) {
      keepWhileClosing(tabId, { sessionKey: heldBy, url })
    }
    release(tabId)
    if (!owner && !heldBy) return
    tabOwner.delete(tabId)
    const bucket = owner ? sessions.get(owner) : undefined

    bucket?.tabs.delete(tabId)
    void persistBuckets()
    if (owner) onChange?.(owner)
    if (heldBy && heldBy !== owner) onChange?.(heldBy)
  })
  chrome.tabs.onReplaced.addListener((tabId, previousId) => {
    void forgetDebuggerLinks(previousId).catch(() => {})
    if (hydrated) return moveHold(previousId, tabId)
    replacedEarly.set(previousId, tabId)
    void ensureTabManagerHydrated().catch(() => {})
  })
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.url && personPages.has(tabId)) {
      personPages.set(tabId, change.url)
      void persistBuckets()
    }
    if (!change.title && !change.url) return
    const sessionKey = personTabs.get(tabId)?.sessionKey ?? tabOwner.get(tabId)

    if (sessionKey) onChange?.(sessionKey)
  })
  chrome.windows.onRemoved.addListener((windowId) => {
    let changed = false

    for (const bucket of sessions.values()) {
      if (bucket.windowId === windowId) {
        bucket.windowId = undefined
        changed = true
      }
    }
    if (changed) void persistBuckets()
  })
}

function getOrCreateBucket(sessionKey: string, title: string): SessionBucket {
  const existing = sessions.get(sessionKey)

  if (existing) {
    if (title) existing.title = title

    return existing
  }
  const color = GROUP_COLORS[colorCursor % GROUP_COLORS.length] ?? 'orange'

  colorCursor++
  const bucket: SessionBucket = {
    color,
    title: title || 'Mexerica',
    tabs: new Set(),
  }

  sessions.set(sessionKey, bucket)

  return bucket
}

/**
 * Opens a URL in a separate background tab (without stealing focus) inside either
 * a color-coded Chrome Tab Group or a dedicated background Mexerica window.
 */
export async function openBackgroundTab(args: {
  sessionKey: string
  sessionTitle: string
  url: string
  mode: BackgroundMode
  anchorWindowId?: number
}): Promise<ManagedTabInfo> {
  await ensureTabManagerHydrated()
  const bucket = getOrCreateBucket(args.sessionKey, args.sessionTitle)
  let tab: chrome.tabs.Tab

  if (args.mode === 'dedicated-window') {
    let winId = bucket.windowId

    if (winId !== undefined) {
      const exists = await chrome.windows.get(winId).catch(() => null)

      if (!exists) winId = undefined
    }
    if (winId === undefined) {
      const win = await chrome.windows.create({
        url: args.url,
        focused: false,
        width: 1280,
        height: 840,
      })

      bucket.windowId = win.id
      tab =
        win.tabs?.[0] ??
        (await chrome.tabs.create({ windowId: win.id, url: args.url, active: false }))
    } else {
      tab = await chrome.tabs.create({ windowId: winId, url: args.url, active: false })
    }
  } else {
    tab = await chrome.tabs.create({
      url: args.url,
      active: false,
      ...(args.anchorWindowId ? { windowId: args.anchorWindowId } : {}),
    })
    if (tab.id !== undefined) {
      tabOwner.set(tab.id, args.sessionKey)
      try {
        let groupId = bucket.groupId

        if (groupId !== undefined) {
          const valid = await chrome.tabGroups.get(groupId).catch(() => null)

          if (!valid || (tab.windowId !== undefined && valid.windowId !== tab.windowId)) {
            groupId = undefined
          }
        }
        const nextGroupId = await chrome.tabs.group({
          tabIds: [tab.id],
          ...(groupId !== undefined ? { groupId } : {}),
        })

        bucket.groupId = nextGroupId
        await chrome.tabGroups.update(nextGroupId, {
          title: `Mexerica · ${bucket.title.slice(0, 18)}`,
          color: bucket.color,
        })
      } catch {
        // Tab grouping can fail on popup windows; tab still works in background.
      }
    }
  }

  if (tab.id === undefined) throw new Error('Chrome did not return a tab id')
  bucket.tabs.add(tab.id)
  tabOwner.set(tab.id, args.sessionKey)
  // The Agent opened it just now, so it is not the page of the person coming back.
  release(tab.id)
  await persistBuckets()
  recordDiag('info', `Opened background tab ${tab.id} (${args.mode})`)

  return {
    tabId: tab.id,
    title: tab.title ?? args.url,
    url: tab.url ?? tab.pendingUrl ?? args.url,
    background: true,
    windowId: tab.windowId,
    groupId: tab.groupId,
  }
}

export async function listSessionTabs(
  sessionKey: string,
  primaryTabId?: number | null,
  forPanel?: ReadonlySet<number>,
): Promise<ManagedTabInfo[]> {
  await ensureTabManagerHydrated()
  const bucket = sessions.get(sessionKey)
  const ids = new Set<number>()

  if (primaryTabId) ids.add(primaryTabId)
  if (bucket) {
    for (const id of bucket.tabs) ids.add(id)
  }

  if (forPanel) {
    for (const id of forPanel) ids.add(id)
    for (const id of personTabs.keys()) {
      if (heldBySession(sessionKey, id)) ids.add(id)
    }
  }
  /** The panel shows a tab held in another conversation only when it is open on that very tab. */
  const mayShow = (id: number, hold: PersonTab | undefined) => {
    if (hold) return Boolean(forPanel) && (heldBySession(sessionKey, id) || id === primaryTabId)
    const owner = tabOwner.get(id)

    return !owner || owner === sessionKey
  }
  const out: ManagedTabInfo[] = []
  let pruned = false

  for (const id of ids) {
    if (!mayShow(id, personTabs.get(id))) continue
    let tab: chrome.tabs.Tab | null

    try {
      tab = await lookupTab(id)
    } catch {
      continue
    }
    if (!tab || tab.id === undefined) {
      if (bucket?.tabs.delete(id)) pruned = true
      tabOwner.delete(id)
      continue
    }
    // Ownership can change while Chrome resolves the tab information.
    const hold = personTabs.get(id)

    if (!mayShow(id, hold)) continue
    out.push({
      ...(hold && {
        control: !heldBySession(sessionKey, id)
          ? 'elsewhere'
          : hold.confirmed
            ? 'person'
            : 'taking',
      }),
      ...(forPanel && bucket?.tabs.has(id) && { canCloseWithGroup: true }),
      tabId: tab.id,
      title: tab.title ?? '',
      url: tab.url ?? tab.pendingUrl ?? '',
      background: id !== primaryTabId,
      windowId: tab.windowId,
      groupId: tab.groupId,
    })
  }
  if (pruned) await persistBuckets()

  return out
}

/** Keeps a tab that a session's own action opened, so the session can go on in it. */
export async function adoptTab(sessionKey: string, title: string, tabId: number): Promise<void> {
  await ensureTabManagerHydrated()
  if (personHasTab(tabId) || tabOwner.has(tabId)) return
  getOrCreateBucket(sessionKey, title).tabs.add(tabId)
  tabOwner.set(tabId, sessionKey)
  await persistBuckets()
}

export function isSessionManagedTab(sessionKey: string, tabId: number): boolean {
  return sessions.get(sessionKey)?.tabs.has(tabId) === true
}

export function getSessionManagedTabIds(sessionKey: string): number[] {
  const bucket = sessions.get(sessionKey)

  return bucket ? [...bucket.tabs] : []
}

export function ownerSessionOfTab(tabId: number): string | undefined {
  return tabOwner.get(tabId)
}

export async function closeSessionTabs(sessionKey: string): Promise<number> {
  await ensureTabManagerHydrated()
  const bucket = sessions.get(sessionKey)

  if (!bucket || bucket.tabs.size === 0) return 0
  const ids = [...bucket.tabs].filter((id) => !personHasTab(id))

  if (ids.length === 0) return 0
  for (const id of ids) {
    bucket.tabs.delete(id)
    tabOwner.delete(id)
  }
  await chrome.tabs.remove(ids).catch(() => {})
  await persistBuckets()
  recordDiag('info', `Closed ${ids.length} background tab(s)`)

  return ids.length
}

export function allManagedTabIds(): number[] {
  return [...tabOwner.keys()]
}
