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

const sessions = new Map<string, SessionBucket>()
const tabOwner = new Map<number, string>()
let colorCursor = 0
let listenersInstalled = false
let hydrated = false
let hydratePromise: Promise<void> | null = null

async function persistBuckets(): Promise<void> {
  if (!chrome.storage.session) return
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
  await chrome.storage.session.set({ [SESSION_STORAGE_KEY]: payload }).catch(() => {})
}

/** Restores managed tab buckets after an MV3 service worker restart and drops closed tabs. */
export async function ensureTabManagerHydrated(): Promise<void> {
  if (hydrated) return
  if (hydratePromise) return hydratePromise
  hydratePromise = (async () => {
    try {
      const raw = await chrome.storage.session?.get(SESSION_STORAGE_KEY).catch(() => null)
      const saved = raw?.[SESSION_STORAGE_KEY] as Record<string, PersistedBucket> | undefined

      if (saved && typeof saved === 'object') {
        for (const [sessionKey, item] of Object.entries(saved)) {
          if (!item || !Array.isArray(item.tabs)) continue
          const aliveTabs = new Set<number>()

          for (const tabId of item.tabs) {
            if (typeof tabId !== 'number') continue
            const exists = await chrome.tabs.get(tabId).catch(() => null)

            if (exists?.id !== undefined) {
              aliveTabs.add(exists.id)
              tabOwner.set(exists.id, sessionKey)
            }
          }
          if (aliveTabs.size > 0) {
            sessions.set(sessionKey, {
              color: item.color || 'orange',
              title: item.title || 'Mexerica',
              groupId: item.groupId,
              windowId: item.windowId,
              tabs: aliveTabs,
            })
          }
        }
      }
      hydrated = true
      await persistBuckets()
    } finally {
      hydratePromise = null
    }
  })()

  return hydratePromise
}

export function installTabManagerListeners(onChange?: (sessionKey: string) => void): void {
  if (listenersInstalled) return
  listenersInstalled = true
  chrome.tabs.onRemoved.addListener((tabId) => {
    const owner = tabOwner.get(tabId)

    if (!owner) return
    tabOwner.delete(tabId)
    const bucket = sessions.get(owner)

    bucket?.tabs.delete(tabId)
    void persistBuckets()
    onChange?.(owner)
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
): Promise<ManagedTabInfo[]> {
  await ensureTabManagerHydrated()
  const bucket = sessions.get(sessionKey)
  const ids = new Set<number>()

  if (primaryTabId) ids.add(primaryTabId)
  if (bucket) {
    for (const id of bucket.tabs) ids.add(id)
  }

  const out: ManagedTabInfo[] = []
  let pruned = false

  for (const id of ids) {
    const tab = await chrome.tabs.get(id).catch(() => null)

    if (!tab || tab.id === undefined) {
      if (bucket?.tabs.delete(id)) pruned = true
      tabOwner.delete(id)
      continue
    }
    out.push({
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
  if (tabOwner.has(tabId)) return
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
  const ids = [...bucket.tabs]

  bucket.tabs.clear()
  for (const id of ids) tabOwner.delete(id)
  await persistBuckets()
  await chrome.tabs.remove(ids).catch(() => {})
  recordDiag('info', `Closed ${ids.length} background tab(s)`)

  return ids.length
}

export function allManagedTabIds(): number[] {
  return [...tabOwner.keys()]
}
