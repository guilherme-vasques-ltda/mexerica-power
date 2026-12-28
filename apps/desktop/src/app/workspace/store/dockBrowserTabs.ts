// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { emptyNavigation } from '../../../lib/app-routes/parseShared.ts'
import { navigationFromAppPath } from '../../../lib/appRoutes.ts'
import {
  dockHistoryKey,
  parseDockHistory,
  readDockHistorySnapshot,
} from '../../../lib/dockHistory.ts'
import { markBrowserAudioAgent } from '../../../mexerica/browser-audio/store.ts'
import { createWorkspaceTabFromNavigation } from '../../workspaceTabFactory.ts'
import { browserViewId, isWatchedDockTab, setWatchedDockTab } from '../watchedDockTabs.ts'

import { dockMirror } from './dockMirror.ts'
import { currentSessionKey, selectBucket, sessionKeyOf } from './workspaceState.ts'

import type { BotProfile } from '../../../../shared/mexerica/browser-profiles'
import type { DockMirror } from './dockMirror'
import type { OpenTabOptions } from './workspaceActions'
import type { WorkspaceState } from './workspaceState'
import type { WorkspaceActions, WorkspaceStore } from './workspaceStore'

/** One browser tab in a conversation's dock, as the iPhone's Dock panel lists it. */
export type DockBrowserTab = { id: string; url: string; title: string }

/**
 * The conversation's browser tabs as its dock holds them: whoever opened them
 * (the agent or the user), restored after a restart or open now. The store
 * hydrates every persisted dock at start, so this is the whole set.
 */
export function dockBrowserTabs(state: WorkspaceState, sessionId: string): DockBrowserTab[] {
  return (state.buckets[sessionKeyOf(sessionId)]?.tabs ?? [])
    .filter((tab) => tab.active === 'team.browser')
    .map((tab) => ({
      id: tab.id,
      url: tab.browserUrl ?? '',
      title: tab.pageMeta?.title ?? tab.restoredTitle ?? '',
    }))
}

/** How long a watched tab may take to mount and attach its page. */
const ATTACH_TIMEOUT_MS = 15_000

type PaneStore = {
  userId: string
  getState: () => WorkspaceState
  dispatch: WorkspaceStore['dispatch']
  actions: Pick<WorkspaceActions, 'mountTab' | 'closeTab' | 'openTabInSession'>
}

/** A page the phone opens in a dock: an app path from New Tab or history, or a workspace page key. */
type OpenTarget = { href: string } | { page: string }

/** Every split pane's store; a conversation's dock lives in whichever pane holds it. */
const stores = new Set<PaneStore>()

export function browserDock(tabId: string) {
  for (const store of stores) {
    for (const [sessionKey, bucket] of Object.entries(store.getState().buckets))
      if (bucket.tabs.some((tab) => tab.id === tabId)) return { store, sessionKey, bucket }
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- merges into Window
  interface Window {
    /** Read by the main process (`dock-mirror.ts`) when the iPhone asks for a dock. */
    nuphosDockMirror?: (sessionId: string, teamId: string) => DockMirror | null
    nuphosShowAgentTab?: (sessionId: string, tabId: string) => 'visible' | 'background' | null
    nuphosCloseDockTab?: (
      sessionId: string,
      tabId: string,
      options?: { onlyIfHidden?: boolean; closeRequestId?: string },
    ) => boolean
    nuphosOpenDockTab?: (sessionId: string, teamId: string, target: OpenTarget) => string | null
    /**
     * A phone starts watching a dock tab (`browser-view.ts`): its page is mounted and kept
     * painting at `width`x`height`. Resolves the page's webContents id, or null.
     */
    nuphosWatchDockTab?: (
      sessionId: string,
      tabId: string,
      width: number,
      height: number,
    ) => Promise<number | null>
    nuphosUnwatchDockTab?: (tabId: string) => void
    /**
     * An agent's `open` (`browser-tabs.ts`): `url` in a new tab of the conversation's dock,
     * unseen and kept painting at a desktop's size. Resolves the tab and its page's webContents id.
     */
    nuphosOpenAgentTab?: (
      sessionId: string,
      teamId: string,
      url: string,
      agentToken?: string,
      profile?: BotProfile,
    ) => Promise<{ tab: string; id: number } | null>
  }
}

/** The pane store holding the conversation's dock, if any pane does. */
const storeWithDock = (sessionId: string) =>
  [...stores].find((store) => store.getState().buckets[sessionKeyOf(sessionId)] !== undefined)

function mirrorDock(sessionId: string, teamId: string): DockMirror | null {
  const store = storeWithDock(sessionId) ?? [...stores][0]

  if (!store) return null
  const history = parseDockHistory(readDockHistorySnapshot(dockHistoryKey(store.userId, teamId)))

  return dockMirror(store.getState(), sessionId, history)
}

function isDockTabVisible(state: WorkspaceState, sessionId: string, tabId: string): boolean {
  const key = sessionKeyOf(sessionId)
  const bucket = selectBucket(state, key)

  return currentSessionKey(state) === key && bucket.dockOpen && bucket.activeTabId === tabId
}

function hasDockTab(store: PaneStore, sessionId: string, tabId: string): boolean {
  const { buckets } = store.getState()
  const key = sessionKeyOf(sessionId)

  return Object.hasOwn(buckets, key) && buckets[key].tabs.some((tab) => tab.id === tabId)
}

function clearWatchedDockTab(tabId: string): void {
  try {
    setWatchedDockTab(tabId, null)
  } catch {
    // Best-effort cleanup so a throwing subscriber cannot mask confirmed store removal.
  }
}

function closeDockTab(
  sessionId: string,
  tabId: string,
  options?: { onlyIfHidden?: boolean; closeRequestId?: string },
): boolean {
  const store = [...stores].find((candidate) => hasDockTab(candidate, sessionId, tabId))

  if (!store) return false
  if (options?.onlyIfHidden && isDockTabVisible(store.getState(), sessionId, tabId)) return false
  if (options?.closeRequestId !== undefined) {
    const bridge = (
      window as unknown as {
        api?: { confirmIdleTabClose?: (id: string, requestId: string) => boolean }
      }
    ).api

    if (!bridge?.confirmIdleTabClose?.(tabId, options.closeRequestId)) return false
    const stillPresent = () =>
      [...stores].some((candidate) => hasDockTab(candidate, sessionId, tabId))

    try {
      store.actions.closeTab(tabId)
    } catch {
      const removed = !stillPresent()

      if (removed) clearWatchedDockTab(tabId)

      return removed
    }
    const removed = !stillPresent()

    if (removed) clearWatchedDockTab(tabId)

    return removed
  }
  store.actions.closeTab(tabId)

  return true
}

/** Opens a page in the conversation's dock without bringing it on screen; only this team's pages. */
function openDockTab(
  sessionId: string,
  teamId: string,
  target: OpenTarget,
  options?: OpenTabOptions,
  audio?: { agentToken?: string; profile?: BotProfile },
): string | null {
  const store = storeWithDock(sessionId) ?? [...stores][0]
  const navigation =
    'href' in target
      ? target.href.startsWith(`/teams/${encodeURIComponent(teamId)}/`)
        ? navigationFromAppPath(target.href)
        : null
      : emptyNavigation({ kind: 'team', teamId }, target.page)

  if (!store || navigation?.scope.teamId !== teamId) return null
  const tab = createWorkspaceTabFromNavigation(navigation)

  if (audio?.profile) tab.browserProfile = audio.profile
  if (audio) markBrowserAudioAgent(tab.id, audio.agentToken ?? tab.id)
  store.actions.openTabInSession(sessionId, tab, options)

  return tab.id
}

async function watchDockTab(
  sessionId: string,
  tabId: string,
  width: number,
  height: number,
  agent = false,
  agentToken?: string,
) {
  const store = [...stores].find((candidate) =>
    dockBrowserTabs(candidate.getState(), sessionId).some((tab) => tab.id === tabId),
  )

  // One phone per tab: a second would resize the first's page and end its watch on leaving.
  if (!store || isWatchedDockTab(tabId)) return null
  if (
    !agent &&
    store.getState().buckets[sessionKeyOf(sessionId)]?.tabs.find((t) => t.id === tabId)
      ?.browserProfile?.kind === 'temporary'
  )
    return null
  // Mark before mountTab so BrowserView sees `agent: true` and its exact token when creating the <webview>.
  setWatchedDockTab(tabId, { width, height, sessionId, agent, agentToken })
  store.actions.mountTab(sessionId, tabId)
  const id = await browserViewId(tabId, ATTACH_TIMEOUT_MS)

  // A page that never attached leaves no watch behind to keep the pane laid out.
  if (id === null) setWatchedDockTab(tabId, null)

  return id
}

// A delayed agent show belongs to the original dock. Only explicit navigation
// (a notification click or the phone's focus action) may change conversations.
function showAgentTab(sessionId: string, tabId: string) {
  const store = [...stores].find((pane) =>
    dockBrowserTabs(pane.getState(), sessionId).some((tab) => tab.id === tabId),
  )

  if (!store) return null
  const sessionKey = sessionKeyOf(sessionId)

  store.dispatch({ type: 'activateTab', sessionKey, tabId })
  store.dispatch({ type: 'setDockOpen', sessionKey, open: true })

  return currentSessionKey(store.getState()) === sessionKey ? 'visible' : 'background'
}

/** The page size of an agent's tab, whatever the user's screen: sites lay out for a desktop. */
const AGENT_PAGE = { width: 1440, height: 900 }

async function openAgentTab(
  sessionId: string,
  teamId: string,
  url: string,
  agentToken?: string,
  profile?: BotProfile,
) {
  const query = new URLSearchParams({ url })
  const tab = openDockTab(
    sessionId,
    teamId,
    { href: `/teams/${encodeURIComponent(teamId)}/browser?${query.toString()}` },
    { background: true },
    { agentToken, profile },
  )

  if (!tab) return null
  const id = await watchDockTab(
    sessionId,
    tab,
    AGENT_PAGE.width,
    AGENT_PAGE.height,
    true,
    agentToken ?? tab,
  )

  // A page that never attached is no tab the agent can drive.
  if (id === null) closeDockTab(sessionId, tab)

  return id === null ? null : { tab, id }
}

/** Mirrors a pane's docks to the main process, and lets the phone change and watch them, while it is mounted. */
export function exposeDockBrowserTabs(store: PaneStore): () => void {
  stores.add(store)
  window.nuphosDockMirror = mirrorDock
  window.nuphosCloseDockTab = closeDockTab
  window.nuphosOpenDockTab = openDockTab
  window.nuphosWatchDockTab = watchDockTab
  window.nuphosUnwatchDockTab = (tabId) => setWatchedDockTab(tabId, null)
  window.nuphosOpenAgentTab = openAgentTab
  window.nuphosShowAgentTab = showAgentTab

  return () => {
    stores.delete(store)
  }
}
