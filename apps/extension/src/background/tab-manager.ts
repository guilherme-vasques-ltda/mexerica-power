// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { recordDiag } from './diagnostics'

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

const personTabs = new Map<number, PersonTab>()
const sessions = new Map<string, SessionBucket>()
const tabOwner = new Map<number, string>()
let colorCursor = 0
let listenersInstalled = false
let hydrated = false
let hydratePromise: Promise<void> | null = null
let lastWrite = Promise.resolve()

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
  const store = chrome.storage.session

  if (!store) throw new Error('Chrome session storage is unavailable.')
  await store.set({ [SESSION_STORAGE_KEY]: payload, [PERSON_TABS_KEY]: held })
  if (change && personTabs.has(change.tabId)) {
    if (change.value) personTabs.set(change.tabId, change.value)
    else personTabs.delete(change.tabId)
  }
}

function persistBuckets(change?: { tabId: number; value?: PersonTab }): Promise<void> {
  const next = lastWrite.then(() => writeBuckets(change))

  lastWrite = next.catch(() => {})

  return change ? next : lastWrite
}

export function personHasTab(tabId: number): boolean {
  return personTabs.has(tabId)
}

export function heldBySession(sessionKey: string, tabId: number): boolean {
  return personTabs.get(tabId)?.sessionKey === sessionKey
}

export function reserveTabForPerson(sessionKey: string, tabId: number): boolean {
  if (!hydrated) return false
  const current = personTabs.get(tabId)

  if (current) return current.sessionKey === sessionKey
  personTabs.set(tabId, { sessionKey, confirmed: false })
  void persistBuckets()

  return true
}

export async function confirmTabForPerson(sessionKey: string, tabId: number): Promise<boolean> {
  await ensureTabManagerHydrated()
  if (personTabs.get(tabId)?.sessionKey !== sessionKey) return false
  await persistBuckets({ tabId, value: { sessionKey, confirmed: true } })

  return personTabs.has(tabId)
}

export async function returnTabToAgent(sessionKey: string, tabId: number): Promise<boolean> {
  await ensureTabManagerHydrated()
  const current = personTabs.get(tabId)

  if (!current?.confirmed || current.sessionKey !== sessionKey) return false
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
  const store = chrome.storage.session

  if (!store) throw new Error('Chrome session storage is unavailable.')
  const raw = await store.get([SESSION_STORAGE_KEY, PERSON_TABS_KEY])
  const saved = raw[SESSION_STORAGE_KEY] as Record<string, PersistedBucket> | undefined
  const held = raw[PERSON_TABS_KEY] as Record<number, PersonTab> | undefined
  const restoredBuckets = new Map<string, SessionBucket>()
  const restoredOwners = new Map<number, string>()
  const restoredHolds = new Map<number, PersonTab>()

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
    if (await lookupTab(tabId)) restoredHolds.set(tabId, item)
  }
  // Do not publish partial information or write it back if any part of the load failed.
  for (const [key, bucket] of restoredBuckets) sessions.set(key, bucket)
  for (const [id, key] of restoredOwners) tabOwner.set(id, key)
  for (const [id, hold] of restoredHolds) personTabs.set(id, hold)
  hydrated = true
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
  chrome.tabs.onRemoved.addListener((tabId) => {
    const owner = tabOwner.get(tabId)

    const heldBy = personTabs.get(tabId)?.sessionKey

    personTabs.delete(tabId)
    if (!owner && !heldBy) return
    tabOwner.delete(tabId)
    const bucket = owner ? sessions.get(owner) : undefined

    bucket?.tabs.delete(tabId)
    void persistBuckets()
    if (owner) onChange?.(owner)
    if (heldBy && heldBy !== owner) onChange?.(heldBy)
  })
  chrome.tabs.onReplaced.addListener((tabId, previousId) => {
    const hold = personTabs.get(previousId)

    if (!hold) return
    personTabs.set(tabId, { ...hold, confirmed: false })
    personTabs.delete(previousId)
    void persistBuckets()
    onChange?.(hold.sessionKey)
  })
  chrome.tabs.onUpdated.addListener((tabId, change) => {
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
    for (const [id, hold] of personTabs) {
      if (hold.sessionKey === sessionKey) ids.add(id)
    }
  }
  const out: ManagedTabInfo[] = []
  let pruned = false

  for (const id of ids) {
    const hold = personTabs.get(id)

    const owner = ownerSessionOfTab(id)

    if (
      (owner && owner !== sessionKey) ||
      (hold && (!forPanel || hold.sessionKey !== sessionKey))
    ) {
      continue
    }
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
    const currentHold = personTabs.get(id)

    if (currentHold && (!forPanel || currentHold.sessionKey !== sessionKey)) continue
    out.push({
      ...(currentHold && { control: currentHold.confirmed ? 'person' : 'taking' }),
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
