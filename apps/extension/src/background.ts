// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BATCH_END_MS, runActionBatch } from './background/action-batch'
import {
  captureTabScreenshot,
  forgetCdpTab,
  isUnreadPage,
  leavesNoTrace,
  lockForAction,
  lookTab,
  performObservedAction,
  readTabDevtools,
  stillHolds,
} from './background/cdp-driver'
import {
  attachedTabIds,
  detachDebugger,
  installDebuggerListeners,
  onDebuggerDetach,
  releaseDebuggerLink,
  releaseDebuggerLinks,
  setAttachCheck,
  withDebuggerScope,
} from './background/debugger-hub'
import { ANSWER_WAIT_MS } from './api/mexerica-client'
import { recentDiagEvents, recordDiag } from './background/diagnostics'
import { reportDownloads } from './background/downloads'
import { clearNotice, maybeNotifyUser, setToolbarBadge } from './background/notices'
import {
  adoptTab,
  allManagedTabIds,
  closeSessionTabs,
  confirmTabForPerson,
  ensureTabManagerHydrated,
  getSessionManagedTabIds,
  heldBySession,
  installTabManagerListeners,
  isSessionManagedTab,
  listSessionTabs,
  openBackgroundTab,
  ownerSessionOfTab,
  personHasTab,
  reserveTabForPerson,
  returnTabToAgent,
} from './background/tab-manager'
import { pageOf } from './background/held-pages'
import { applyMexericaPageOverlay } from './content/page-overlay'
import { markMentionsNoticed } from './mexerica/mentions-notice'
import { MEXERICA_SYMBOL_SVG } from './shared/brand'
import { setLocale, t } from './shared/i18n'
import { isWebUrl, PANEL_PORT_NAME, STATUS_PORT_NAME } from './shared/protocol'
import { accountKey, isOnboarded, loadAuth, loadSettings } from './shared/storage'
import {
  enqueuePendingXMention,
  keepXMentionsOf,
  parseXHandles,
  sanitizeXMentionPayload,
  X_MENTIONS_MATCHES,
  X_MENTIONS_SCRIPT_ID,
} from './shared/x-mentions'

import type { StepReport } from './background/action-batch'
import { changedAmounts } from './background/action-lock'

import type { FoundLock, Sending } from './background/action-lock'
import type { PageChanges, StepProof, Watched } from './background/page-changes'
import type { PageOverlayCommand } from './content/page-overlay'
import type { PendingXMention } from './shared/x-mentions'
import type {
  BackgroundMode,
  BatchAction,
  BgToPanelMessage,
  BrowserAction,
  DiagnosticsSnapshot,
  DriverMode,
  ExtensionCall,
  ExtensionCallResult,
  PanelToBgMessage,
} from './shared/protocol'

type PanelEntry = {
  port: chrome.runtime.Port
  tabId: number | null
  sessionKey: string
  sessionTitle: string
  driverMode: DriverMode
  backgroundMode: BackgroundMode
  working: boolean
  /** Tabs of the person this session acted in, released when it stops. */
  borrowedTabs: Set<number>
  tabAgents: Map<number, string>
  tabsRevision: number
}

type PendingWait = {
  callId: string
  /** The panel it belongs to; its conversation may change while this waits. */
  entry: PanelEntry
  tabId: number
  kind: 'approval' | 'handoff' | 'countdown'
  settle: (value: boolean) => void
}

const panels = new Map<chrome.runtime.Port, PanelEntry>()
const statusPorts = new Set<chrome.runtime.Port>()
const pendingWaits = new Map<string, PendingWait>()
const activeOverlayTabs = new Set<number>()
const tabQueues = new Map<number, Promise<void>>()
const changingTabControl = new Set<number>()
let pushTimer: ReturnType<typeof setTimeout> | undefined
/** A page that hangs never ends its step: past this the debugger lets go of it anyway. */
const CUT_AFTER_MS = 3000
const LOAD_WAIT_MS = 10_000
/** Past this the panel says it could not confirm; the tab stays out of reach meanwhile. */
const TAKE_WAIT_MS = 12_000
/** Tabs of the person with a step running now; the queue allows one step per tab. */
const borrowedSteps = new Set<number>()
/** Steps going on or waiting for their tab: a stop has to reach them also when nothing waits for it. */
type RunningBatch = {
  /** The panel that started it; its conversation may change while this runs. */
  entry: PanelEntry
  sessionKey: string
  tabId?: number
  released?: boolean
  stopped: boolean
  receivedAt: number
  /** The question it waits on now. Each has its own id, so an old card never answers a new one. */
  asking?: string
  capture?: AbortController
  confirmCapture?: () => Promise<boolean>
}
const runningBatches = new Map<string, RunningBatch>()
/** Every call this worker received: a cancel for any other one comes from before it restarted. */
const heardCalls = new Set<string>()

chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {})
chrome.storage.session?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {})
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {})
chrome.sidePanel.setOptions({ enabled: false }).catch(() => {})

installDebuggerListeners()
setAttachCheck(async (tabId) => {
  try {
    await ensureTabManagerHydrated()
  } catch {
    return false
  }

  return borrowedSteps.has(tabId) ? canBorrowTab(tabId) : !personHasTab(tabId)
})
chrome.tabs.onCreated.addListener(pushTabsSoon)
chrome.tabs.onRemoved.addListener(pushTabsSoon)
chrome.tabs.onUpdated.addListener((_tabId, change) => {
  if (change.title || change.url) pushTabsSoon()
})
installTabManagerListeners((sessionKey) => {
  for (const entry of panels.values()) {
    if (entry.sessionKey === sessionKey) void pushSessionTabs(entry).catch(reportTabLoadFailure)
  }
  void broadcastDiagnostics().catch(reportTabLoadFailure)
})
void ensureTabManagerHydrated().catch(reportTabLoadFailure)
void syncXMentionsContentScript()

function reportTabLoadFailure(): void {
  recordDiag('warn', 'Chrome could not restore tab control. Try again.')
}

/** The account that saves mentions on X now: none when signed out or when the person turned it off. */
async function xMentionsAccount(): Promise<string | null> {
  const [settings, auth] = await Promise.all([loadSettings(), loadAuth()])

  return auth && settings.xMentionsEnabled !== false ? accountKey(auth) : null
}

async function syncXMentionsContentScript(): Promise<void> {
  const settings = await loadSettings().catch(() => null)
  const account = await xMentionsAccount().catch(() => undefined)
  const enabled = Boolean(account)
  const handles = parseXHandles(settings?.xMentionsHandles)

  // Not being able to read the account is no sign-out.
  if (account !== undefined) await keepXMentionsOf(account).catch(() => {})
  try {
    const registered = await chrome.scripting.getRegisteredContentScripts({
      ids: [X_MENTIONS_SCRIPT_ID],
    })

    if (enabled && registered.length === 0) {
      await chrome.scripting.registerContentScripts([
        {
          id: X_MENTIONS_SCRIPT_ID,
          matches: [...X_MENTIONS_MATCHES],
          js: ['x-mentions-content.js'],
          runAt: 'document_idle',
          persistAcrossSessions: true,
        },
      ])
    } else if (!enabled && registered.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [X_MENTIONS_SCRIPT_ID] })
    }
  } catch {
    // Scripting API may reject if extension is reloading.
  }

  // Push updated handles/enabled state to any open x.com/twitter.com tabs.
  const tabs = await chrome.tabs.query({}).catch(() => [])

  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url) continue
    if (!/^https:\/\/(www\.)?(x|twitter)\.com\//i.test(tab.url)) continue
    void chrome.tabs
      .sendMessage(tab.id, { type: 'x-mentions-config-update', enabled, handles })
      .catch(() => {
        if (!enabled || tab.id === undefined) return
        void chrome.scripting
          .executeScript({ target: { tabId: tab.id }, files: ['x-mentions-content.js'] })
          .catch(() => {})
      })
  }
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return
  if (changes['mexerica.settings'] || changes['mexerica.auth']) void syncXMentionsContentScript()
  if (!changes['mexerica.settings']) return
  const { oldValue, newValue } = changes['mexerica.settings'] as {
    oldValue?: { browserAccess?: boolean }
    newValue?: { browserAccess?: boolean }
  }

  if (oldValue?.browserAccess && !newValue?.browserAccess) void stopAllWork()
  if (oldValue?.browserAccess !== newValue?.browserAccess) pushTabsSoon()
})

onDebuggerDetach((tabId, reason) => {
  // Cancel on Chrome's own bar is a stop too; the next step would take the tab again.
  if (reason === 'canceled_by_user') void stopAllWork()
  forgetCdpTab(tabId)
  void sendOverlay(tabId, { mode: 'clear' })
  for (const entry of panels.values()) {
    if (
      entry.tabId === tabId ||
      entry.borrowedTabs.has(tabId) ||
      isSessionManagedTab(entry.sessionKey, tabId)
    ) {
      postToPanel(entry, { type: 'debugger-detached', tabId, reason })
    }
  }
  void broadcastDiagnostics().catch(reportTabLoadFailure)
})

chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return
  void chrome.sidePanel.setOptions({
    tabId: tab.id,
    path: `panel.html?tab=${tab.id}`,
    enabled: true,
  })
  void chrome.sidePanel.open({ tabId: tab.id }).catch(() => {})
})

chrome.runtime.onInstalled.addListener((details) => {
  void syncXMentionsContentScript()
  if (details.reason === 'install') {
    // The welcome screen says it.
    void markMentionsNoticed()
    void isOnboarded().then((done) => {
      if (!done) {
        void chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') })
      }
    })
  }
})

function postToPanel(entry: PanelEntry, msg: BgToPanelMessage): void {
  try {
    entry.port.postMessage(msg)
  } catch {
    // Port already closed.
  }
}

async function sendOverlay(tabId: number, cmd: PageOverlayCommand): Promise<void> {
  if (cmd.mode === 'clear') activeOverlayTabs.delete(tabId)
  else if (personHasTab(tabId)) return
  else activeOverlayTabs.add(tabId)
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: applyMexericaPageOverlay,
      args: [cmd],
      world: 'ISOLATED',
    })
    .catch(() => {})
}

async function clearAllOverlays(): Promise<void> {
  const tabs = [...activeOverlayTabs]

  activeOverlayTabs.clear()
  await Promise.all(tabs.map((tabId) => sendOverlay(tabId, { mode: 'clear' })))
}

/** Serializes concurrent browser tool actions targeting the same tab. */
async function enqueueTabWork<T>(tabId: number, fn: () => Promise<T>): Promise<T> {
  const previous = tabQueues.get(tabId) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = previous.then(() => gate)

  tabQueues.set(tabId, tail)
  await previous
  try {
    return await fn()
  } finally {
    release()
    if (tabQueues.get(tabId) === tail) tabQueues.delete(tabId)
  }
}

/** The tab the side panel is open on; a panel of the whole window follows the one in front. */
async function primaryTabOf(entry: PanelEntry): Promise<number | undefined> {
  return entry.tabId ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id
}

/** Every tab the Agent can reach from here, also before it works there, and those the person holds. */
async function panelTabs(entry: PanelEntry, primary: number | undefined) {
  const reach = new Set(entry.borrowedTabs)

  if ((await loadSettings()).browserAccess) {
    for (const tab of await openTabsOfPerson()) reach.add(tab.id)
  }

  return listSessionTabs(entry.sessionKey, primary, reach)
}

async function pushSessionTabs(entry: PanelEntry): Promise<void> {
  const { sessionKey } = entry
  const revision = ++entry.tabsRevision
  const primary = await primaryTabOf(entry)
  const tabs = await panelTabs(entry, primary)

  if (sessionKey !== entry.sessionKey || revision !== entry.tabsRevision) return
  postToPanel(entry, {
    type: 'session-tabs',
    sessionKey,
    availablePrimary: tabs.some((tab) => tab.tabId === primary && !tab.control)
      ? (primary ?? null)
      : null,
    tabs: tabs.map((tab) => ({ ...tab, agentName: entry.tabAgents.get(tab.tabId) })),
  })
}

async function pushAllTabs(): Promise<void> {
  await Promise.allSettled([...panels.values()].map(pushSessionTabs))
}

/** Chrome tells of many tabs at once, such as when a window opens; the panels hear it once. */
function pushTabsSoon(): void {
  if (pushTimer || panels.size === 0) return
  pushTimer = setTimeout(() => {
    pushTimer = undefined
    void pushAllTabs()
  }, 250)
}

function stopBatch(batch: RunningBatch): void {
  batch.stopped = true
  batch.capture?.abort()
}

function abortTabWork(tabId: number): void {
  for (const batch of runningBatches.values()) {
    if (batch.tabId !== tabId) continue
    batch.released = true
    stopBatch(batch)
  }
  for (const pending of pendingWaits.values()) {
    if (pending.tabId === tabId) pending.settle(false)
  }
}

async function changeTabControl(
  entry: PanelEntry,
  msg: Extract<PanelToBgMessage, { type: 'take-tab' | 'return-tab' }>,
): Promise<boolean> {
  const { tabId, sessionKey } = msg

  await ensureTabManagerHydrated()
  if (entry.sessionKey !== sessionKey || !panels.has(entry.port) || changingTabControl.has(tabId)) {
    return false
  }
  changingTabControl.add(tabId)
  try {
    if (msg.type === 'return-tab') {
      return await enqueueTabWork(tabId, async () => {
        if (sessionKey !== entry.sessionKey || !panels.has(entry.port)) return false
        const tab = await chrome.tabs.get(tabId).catch(() => null)

        return Boolean(tab && !tab.incognito && (await returnTabToAgent(sessionKey, tabId)))
      })
    }

    const belongsHere =
      tabId === (await primaryTabOf(entry)) ||
      isSessionManagedTab(sessionKey, tabId) ||
      entry.borrowedTabs.has(tabId) ||
      heldBySession(sessionKey, tabId) ||
      (await canBorrowTab(tabId))
    const tab = await chrome.tabs.get(tabId).catch(() => null)

    if (!tab || sessionKey !== entry.sessionKey || !belongsHere) return false
    if (!reserveTabForPerson(sessionKey, tabId, pageOf(tab))) return false
    abortTabWork(tabId)
    const cut = setTimeout(
      () => void detachDebugger(tabId, true).catch(reportTabLoadFailure),
      CUT_AFTER_MS,
    )
    const taken = enqueueTabWork(tabId, async () => {
      clearTimeout(cut)
      await Promise.race([sendOverlay(tabId, { mode: 'clear' }), wait(1000)])
      await detachDebugger(tabId, true)
      forgetCdpTab(tabId)
      if (!(await chrome.tabs.get(tabId).catch(() => null))) return false

      return confirmTabForPerson(sessionKey, tabId)
    })

    return await Promise.race([
      taken,
      wait(TAKE_WAIT_MS).then(() => {
        void taken.then(pushAllTabs, reportTabLoadFailure)

        return false
      }),
    ])
  } finally {
    changingTabControl.delete(tabId)
  }
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function buildDiagnostics(): Promise<DiagnosticsSnapshot> {
  await ensureTabManagerHydrated()
  const managedIds = allManagedTabIds()
  const managedTabs = []

  for (const id of managedIds) {
    const tab = await chrome.tabs.get(id).catch(() => null)

    if (tab?.id !== undefined) {
      managedTabs.push({
        tabId: tab.id,
        title: tab.title ?? '',
        url: tab.url ?? '',
        background: true,
        windowId: tab.windowId,
        groupId: tab.groupId,
      })
    }
  }

  return {
    connectedPanels: panels.size,
    attachedTabs: attachedTabIds(),
    managedTabs,
    events: recentDiagEvents(),
  }
}

async function broadcastDiagnostics(): Promise<void> {
  if (statusPorts.size === 0) return
  const snapshot = await buildDiagnostics()

  for (const port of statusPorts) {
    try {
      port.postMessage({ type: 'diagnostics', snapshot })
    } catch {
      statusPorts.delete(port)
    }
  }
}

async function refreshBadges(): Promise<void> {
  if (pendingWaits.size > 0) {
    await setToolbarBadge('attention')

    return
  }
  const anyWorking = [...panels.values()].some((p) => p.working)

  if (anyWorking) {
    await setToolbarBadge('working')

    return
  }
  await setToolbarBadge(panels.size > 0 ? 'connected' : 'idle')
}

function stopBatches(sessionKey?: string): void {
  for (const batch of runningBatches.values()) {
    if (sessionKey === undefined || batch.sessionKey === sessionKey) stopBatch(batch)
  }
}

function resolveWait(callId: string, approved: boolean, expectedTabId?: number): void {
  const pending = pendingWaits.get(callId)

  if (!pending) return
  if (expectedTabId !== undefined && pending.tabId !== expectedTabId) return
  pending.settle(approved)
}

/**
 * Stops waits, clears overlays, and detaches debuggers ONLY for the given session.
 * Background tabs remain open and tracked in session storage so the user can inspect or resume.
 */
async function stopSessionWork(sessionKey: string, primaryTabId: number | null): Promise<void> {
  stopBatches(sessionKey)
  const release = releaseDebuggerLinks(sessionKey)

  await ensureTabManagerHydrated().catch(reportTabLoadFailure)
  const waitTabIds = new Set<number>()

  for (const pending of [...pendingWaits.values()]) {
    if (pending.entry.sessionKey !== sessionKey) continue
    waitTabIds.add(pending.tabId)
    pending.settle(false)
  }

  const tabsToRelease = new Set<number>(getSessionManagedTabIds(sessionKey))

  for (const tid of waitTabIds) tabsToRelease.add(tid)
  for (const entry of panels.values()) {
    if (entry.sessionKey !== sessionKey) continue
    for (const tid of entry.borrowedTabs) tabsToRelease.add(tid)
    entry.borrowedTabs.clear()
  }
  if (primaryTabId !== null) {
    const usedByOtherPanel = [...panels.values()].some(
      (p) => p.sessionKey !== sessionKey && p.tabId === primaryTabId,
    )

    if (!usedByOtherPanel) tabsToRelease.add(primaryTabId)
  }

  await Promise.all([
    release,
    ...[...tabsToRelease].map((tabId) => sendOverlay(tabId, { mode: 'clear' })),
  ])

  for (const entry of panels.values()) {
    if (entry.sessionKey === sessionKey) {
      entry.working = false
      postToPanel(entry, { type: 'working-state', working: false })
    }
  }
  recordDiag('info', 'Stopped browser work for the conversation')
  await refreshBadges()
  await broadcastDiagnostics()
}

async function stopAllWork(): Promise<void> {
  stopBatches()
  const release = releaseDebuggerLinks()
  for (const pending of [...pendingWaits.values()]) {
    pending.settle(false)
  }
  await Promise.all([clearAllOverlays(), release])
  for (const entry of panels.values()) {
    entry.working = false
    entry.borrowedTabs.clear()
    postToPanel(entry, { type: 'working-state', working: false })
  }
  recordDiag('warn', 'Stopped all active browser work')
  await refreshBadges()
  await broadcastDiagnostics().catch(reportTabLoadFailure)
}

/** True when the person said yes to using this Chrome and the tab is a normal web page. */
async function canBorrowTab(tabId: number): Promise<boolean> {
  if (personHasTab(tabId) || ownerSessionOfTab(tabId)) return false
  if (!(await loadSettings()).browserAccess) return false
  const tab = await chrome.tabs.get(tabId).catch(() => null)

  return (
    !personHasTab(tabId) &&
    !ownerSessionOfTab(tabId) &&
    tab !== null &&
    !tab.incognito &&
    isWebUrl(tab.url ?? tab.pendingUrl)
  )
}

const NO_ACCESS_ERROR =
  'This tab belongs to the person, who has not allowed using their open tabs. Work in the side panel tab or open one with "open_background", or ask them to choose "Use my Chrome" in the Mexerica side panel.'

async function tabNotFound(): Promise<ExtensionCallResult> {
  const { browserAccess } = await loadSettings()

  return browserAccess
    ? { ok: false, code: 'no_tab', error: 'Tab not found. Call "list_tabs" to see the open ones.' }
    : { ok: false, code: 'no_tab', error: NO_ACCESS_ERROR }
}

const TAB_RELEASED: ExtensionCallResult = {
  ok: false,
  code: 'no_tab',
  error:
    'The person took control of this tab. Leave it alone, also with Skyberga or any other tool, until they return it in the side panel; go on in other tabs. A step on its way may have gone out: once it is back, look at the page before repeating anything.',
}

/** The normal web pages the person has open and no conversation nor the person holds. */
async function openTabsOfPerson() {
  return (await chrome.tabs.query({})).flatMap((tab) =>
    tab.id === undefined ||
    personHasTab(tab.id) ||
    ownerSessionOfTab(tab.id) ||
    tab.incognito ||
    !isWebUrl(tab.url)
      ? []
      : [{ ...tab, id: tab.id }],
  )
}

async function listReachableTabs(entry: PanelEntry) {
  const mine = await listSessionTabs(entry.sessionKey, entry.tabId)
  const { browserAccess } = await loadSettings()

  const available = mine.filter((tab) => !personHasTab(tab.tabId))

  if (!browserAccess) return { tabs: available, browserAccess: false }
  const known = new Set(mine.map((tab) => tab.tabId))
  const open = await openTabsOfPerson()

  return {
    browserAccess: true,
    tabs: [
      ...available.filter((tab) => !personHasTab(tab.tabId)),
      ...open.flatMap((tab) =>
        known.has(tab.id)
          ? []
          : [
              {
                tabId: tab.id,
                title: tab.title ?? '',
                url: tab.url,
                background: !tab.active,
                windowId: tab.windowId,
                belongsToPerson: true,
              },
            ],
      ),
    ],
  }
}

/** Time for the answer to reach the server before the side panel closes. */
const CLOSE_AFTER_MS = 1000

const LOCK_TEXT = {
  password: 'lockPassword',
  vault: 'lockVault',
  payment: 'lockPayment',
  unseen: 'lockUnseen',
} as const

async function resolveTargetTab(
  entry: PanelEntry,
  requestedTabId?: number,
): Promise<number | null> {
  await ensureTabManagerHydrated()
  if (requestedTabId !== undefined) {
    const owner = ownerSessionOfTab(requestedTabId)

    if (personHasTab(requestedTabId) || (owner && owner !== entry.sessionKey)) return null
    if (requestedTabId === entry.tabId || isSessionManagedTab(entry.sessionKey, requestedTabId)) {
      const tab = await chrome.tabs.get(requestedTabId).catch(() => null)

      return tab?.id ?? null
    }
    return (await canBorrowTab(requestedTabId)) ? requestedTabId : null
  }
  if (entry.tabId !== null) {
    const owner = ownerSessionOfTab(entry.tabId)

    if (personHasTab(entry.tabId) || (owner && owner !== entry.sessionKey)) return null
    const tab = await chrome.tabs.get(entry.tabId).catch(() => null)

    if (tab?.id !== undefined) return tab.id
  }
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true })

  return active?.id !== undefined && !personHasTab(active.id) ? active.id : null
}

/**
 * Registers the pending wait and timeout BEFORE publishing any UI so responses arriving
 * during overlay injection or IPC can never race `pendingWaits`.
 */
async function waitForUserDecision(args: {
  entry: PanelEntry
  callId: string
  tabId: number
  kind: 'approval' | 'handoff'
  title: string
  detail: string
  maxMs?: number
}): Promise<boolean> {
  const settings = await loadSettings()

  setLocale(settings.language)
  if (personHasTab(args.tabId)) return false

  let settled = false
  let resolvePromise!: (value: boolean) => void
  const decisionPromise = new Promise<boolean>((resolve) => {
    resolvePromise = resolve
  })

  const timer = setTimeout(() => {
    settle(false)
  }, args.maxMs ?? 170_000)

  const settle = (value: boolean) => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    pendingWaits.delete(args.callId)
    void clearNotice(`mexerica-${args.callId}`)
    void sendOverlay(args.tabId, { mode: 'clear' })
    postToPanel(args.entry, { type: 'wait-settled', callId: args.callId })
    resolvePromise(value)
    void refreshBadges()
  }

  pendingWaits.set(args.callId, {
    callId: args.callId,
    entry: args.entry,
    tabId: args.tabId,
    kind: args.kind,
    settle,
  })

  if (args.kind === 'approval') {
    postToPanel(args.entry, {
      type: 'approval-needed',
      callId: args.callId,
      tabId: args.tabId,
      title: args.title,
      detail: args.detail,
    })
    await sendOverlay(args.tabId, {
      mode: 'approval',
      callId: args.callId,
      title: args.title,
      detail: args.detail,
      approveText: t('approve'),
      declineText: t('decline'),
      logoSvg: MEXERICA_SYMBOL_SVG,
    })
  } else {
    postToPanel(args.entry, {
      type: 'handoff-needed',
      callId: args.callId,
      tabId: args.tabId,
      message: args.detail,
    })
    await sendOverlay(args.tabId, {
      mode: 'handoff',
      callId: args.callId,
      title: args.title,
      message: args.detail,
      continueText: t('handoffContinue'),
      stopText: t('stop'),
      logoSvg: MEXERICA_SYMBOL_SVG,
    })
  }

  if (settled) {
    // Wait already resolved while overlay was mounting; ensure overlay is cleared.
    await sendOverlay(args.tabId, { mode: 'clear' })

    return decisionPromise
  }

  void maybeNotifyUser(settings.notifications, `mexerica-${args.callId}`, args.title, args.detail)
  await refreshBadges()

  return decisionPromise
}

/** Longer than the server waits for the answer on the person's computer. */
const COUNTDOWN_MS = ANSWER_WAIT_MS + 10_000

/** The yes of the person to a send, asked by Skyberga while its session is open. */
function waitForCountdown(
  entry: PanelEntry,
  of: string,
  callId: string,
  tabId: number,
  { what, to }: Sending,
): Promise<boolean> {
  return new Promise((resolve) => {
    const settle = (go: boolean) => {
      clearTimeout(timer)
      pendingWaits.delete(callId)
      resolve(go)
    }
    const timer = setTimeout(() => settle(false), COUNTDOWN_MS)

    pendingWaits.set(callId, { callId, entry, tabId, kind: 'countdown', settle })
    postToPanel(entry, { type: 'countdown-needed', callId, of, what, to })
  })
}

async function executeExtensionCall(
  entry: PanelEntry,
  call: ExtensionCall,
): Promise<ExtensionCallResult> {
  await ensureTabManagerHydrated()
  const settings = await loadSettings()

  setLocale(settings.language)
  const { op, params } = call

  if (op === 'list_tabs') {
    return { ok: true, data: await listReachableTabs(entry) }
  }

  if (op === 'list_downloads') {
    const tabs = new Set([
      ...getSessionManagedTabIds(entry.sessionKey),
      ...entry.borrowedTabs,
      ...(entry.tabId === null ? [] : [entry.tabId]),
    ])

    for (const tabId of tabs) {
      if (personHasTab(tabId)) tabs.delete(tabId)
    }

    return { ok: true, data: { downloads: await reportDownloads(tabs) } }
  }

  if (op === 'open_background') {
    const running = runningBatches.get(call.callId)

    if (running?.stopped) return { ok: false, error: 'Stopped by the person.' }
    if (entry.driverMode === 'read-only') {
      return { ok: false, code: 'read_only', error: 'Extension is in read-only mode.' }
    }
    if (!params.url || !isWebUrl(params.url)) {
      return { ok: false, code: 'unsupported', error: 'A valid http(s) URL is required.' }
    }
    if (entry.driverMode === 'ask') {
      const primary = await resolveTargetTab(entry)

      if (primary === null) return tabNotFound()
      if (running) running.tabId = primary
      const ok = await waitForUserDecision({
        entry,
        callId: call.callId,
        tabId: primary,
        kind: 'approval',
        title: t('approvalTitle'),
        detail: `Abrir em segundo plano: ${params.url}`,
      })

      if (!ok) {
        return { ok: false, code: 'declined', error: 'User declined opening background tab.' }
      }
    }
    const anchor = entry.tabId ? await chrome.tabs.get(entry.tabId).catch(() => null) : null
    if (running?.stopped) return { ok: false, error: 'Stopped by the person.' }
    const opened = await openBackgroundTab({
      sessionKey: running?.sessionKey ?? entry.sessionKey,
      sessionTitle: entry.sessionTitle,
      url: params.url,
      mode: entry.backgroundMode,
      anchorWindowId: anchor?.windowId,
    })

    entry.tabAgents.set(opened.tabId, call.agentName)
    await pushSessionTabs(entry)
    await broadcastDiagnostics()

    return { ok: true, data: opened }
  }

  const running = runningBatches.get(call.callId)
  const requested = params.tabId ?? entry.tabId

  if (requested !== null && personHasTab(requested)) return TAB_RELEASED
  if (op === 'close_tab' && params.tabId === undefined) return tabNotFound()
  if (running && requested !== null) running.tabId = requested
  const targetTabId = await resolveTargetTab(entry, params.tabId)

  if (targetTabId === null) return tabNotFound()
  if (running) running.tabId = targetTabId

  return enqueueTabWork(targetTabId, async () => {
    if (running?.released || personHasTab(targetTabId)) return TAB_RELEASED
    if (!running || running.sessionKey !== entry.sessionKey) return tabNotFound()
    // A stopped batch reports where it stopped without a new step.
    if (op !== 'act_batch' && running.stopped) {
      return { ok: false, error: 'Stopped by the person.' }
    }
    const managed = isSessionManagedTab(entry.sessionKey, targetTabId)
    const own = managed || (op !== 'close_tab' && targetTabId === entry.tabId)

    if (!own && !(await canBorrowTab(targetTabId))) return tabNotFound()
    if (running.released || personHasTab(targetTabId)) return TAB_RELEASED
    if (!own) {
      entry.borrowedTabs.add(targetTabId)
      borrowedSteps.add(targetTabId)
    }
    if (entry.tabAgents.get(targetTabId) !== call.agentName) {
      entry.tabAgents.set(targetTabId, call.agentName)
      void pushSessionTabs(entry).catch(reportTabLoadFailure)
    }
    try {
      const result = await withDebuggerScope(
        targetTabId,
        {
          sessionKey: running.sessionKey,
          isCurrent: () =>
            !running.stopped &&
            !running.released &&
            running.sessionKey === entry.sessionKey &&
            !personHasTab(targetTabId),
        },
        () => runResolvedTabOp(entry, call, targetTabId, managed),
      )

      if (running.released || personHasTab(targetTabId)) return TAB_RELEASED
      if (own || (await loadSettings()).browserAccess) return result
      await detachDebugger(targetTabId)

      return tabNotFound()
    } catch {
      return { ok: false, error: 'Chrome could not finish this step.' }
    } finally {
      borrowedSteps.delete(targetTabId)
    }
  })
}

async function runResolvedTabOp(
  entry: PanelEntry,
  call: ExtensionCall,
  tabId: number,
  managed: boolean,
): Promise<ExtensionCallResult> {
  if (call.op === 'focus_tab') {
    await focusTab(tabId)

    return { ok: true, data: { tabId, focused: true } }
  }
  if (call.op !== 'close_tab') return runSerializedTabOp(entry, call, tabId)
  if (!managed && entry.driverMode === 'read-only') {
    return { ok: false, code: 'read_only', error: 'Extension is in read-only mode.' }
  }
  if (!managed && entry.driverMode === 'ask') {
    const { title, url } = await chrome.tabs.get(tabId)
    const ok = await waitForUserDecision({
      entry,
      callId: call.callId,
      tabId,
      kind: 'approval',
      title: t('approvalTitle'),
      detail: `✕ ${title || url}`,
    })

    if (!ok) return { ok: false, code: 'declined', error: 'User declined closing this tab.' }
  }
  await sendOverlay(tabId, { mode: 'clear' })
  await detachDebugger(tabId)
  if (personHasTab(tabId)) return TAB_RELEASED
  if (runningBatches.get(call.callId)?.stopped) {
    return { ok: false, error: 'Stopped by the person.' }
  }
  if (tabId === entry.tabId) {
    // The side panel goes with its tab, so the answer has to leave before it.
    setTimeout(() => {
      if (!personHasTab(tabId)) void chrome.tabs.remove(tabId).catch(() => {})
    }, CLOSE_AFTER_MS)

    return { ok: true, data: { closing: tabId, endsConnection: true } }
  }
  await chrome.tabs.remove(tabId).catch(() => {})
  // A page with something unsaved may ask the person first, and then the tab is still there.
  const left = await chrome.tabs.get(tabId).catch(() => null)

  await pushSessionTabs(entry)

  return left
    ? { ok: false, error: 'The tab is still open: its page may be asking the person to confirm.' }
    : { ok: true, data: { closed: tabId } }
}

async function focusTab(tabId: number): Promise<void> {
  const tab = await chrome.tabs.update(tabId, { active: true })

  if (tab.windowId !== undefined) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {})
  }
}

/** The banner with Stop, on the tab in front only; a tab behind shows nothing on the page. */
async function showWorking(entry: PanelEntry, tabId: number, label?: string): Promise<void> {
  if (tabId !== entry.tabId) return
  await sendOverlay(tabId, {
    mode: 'working',
    label: label ?? t('working'),
    stopText: t('stop'),
    logoSvg: MEXERICA_SYMBOL_SVG,
  })
}

/** Steps that may send what was filled in before them. */
const USES_FIELDS = new Set<BrowserAction['kind']>(['click', 'double_click', 'press'])

const BY_HAND =
  'Not sent: the final amount of this payment, or what this part of the page does, cannot be verified, and a yes from the person does not cover that. Do not guess it and do not try again. Tell the person to finish this step by hand on the page, with op "handoff".'

const SENSITIVE_FIELD =
  'Target is a sensitive field (password, card, or 2FA). Call op "handoff" so the user enters it safely.'

const NOT_COUNTED =
  'Not sent: the person said no, did not answer, or the question could not be shown to them. Do not send it again or another way unless they ask in a new message.'

type StepResult = { refused: ExtensionCallResult } | { changes?: PageChanges; proof?: StepProof }

/** One action on a page: the fixed lock and the person's mode first, then the action itself. */
async function performStep(
  entry: PanelEntry,
  call: ExtensionCall,
  tabId: number,
  action: BrowserAction,
  label?: string,
  batch?: {
    progress: { sent: boolean; stopped: () => boolean }
    /** When every question has to be over. */
    endsAt: number
  },
): Promise<StepResult> {
  if (entry.driverMode === 'read-only') {
    return {
      refused: { ok: false, code: 'read_only', error: 'Extension is in read-only mode.' },
    }
  }
  const running = runningBatches.get(call.callId)
  const checkStop = () => {
    if (running?.stopped || personHasTab(tabId)) throw new Error('Stopped by the person.')
  }
  /** Each lock the person said yes to, as it was then. */
  const approved = new Map<FoundLock['kind'], FoundLock>()
  const whatChanged = (seen: FoundLock, now: FoundLock) =>
    [
      changedAmounts(seen.amounts, now.amounts) ||
        (seen.total === now.total ? '' : `${seen.total ?? '—'} → ${now.total ?? '—'}`),
      seen.label === now.label
        ? ''
        : `${seen.label.slice(0, 60) || '—'} → ${now.label.slice(0, 60) || '—'}`,
    ]
      .filter(Boolean)
      .join(' · ')
  let asked = false
  const ask = async (lock: FoundLock | null): Promise<StepResult | null> => {
    checkStop()
    if (lock?.unverified) {
      const error = lock.kind === 'password' ? SENSITIVE_FIELD : BY_HAND

      return { refused: { ok: false, code: 'sensitive_field', error } }
    }
    const seen = lock && approved.get(lock.kind)
    const money = [lock?.total, seen && whatChanged(seen, lock)]
      .filter(Boolean)
      .map((text) => ` · ${text}`)
      .join('')
    const step = label || `${action.kind}${action.url ? ` → ${action.url}` : ''}`
    // Each question is its own card, so a double click on one never answers the next.
    const callId = batch || asked ? crypto.randomUUID() : call.callId

    asked = true
    if (running) running.asking = callId
    const yes = await waitForUserDecision({
      entry,
      callId,
      tabId,
      kind: 'approval',
      title: t('approvalTitle'),
      detail: lock && lock.kind !== 'send' ? `${t(LOCK_TEXT[lock.kind])} ${step}${money}` : step,
      ...(batch ? { maxMs: Math.max(0, batch.endsAt - Date.now()) } : {}),
    })

    if (!yes) {
      return {
        refused: { ok: false, code: 'declined', error: 'User declined this browser action.' },
      }
    }
    // Answering took the banner away with the card, and the batch goes on.
    if (batch) await showWorking(entry, tabId, call.params.label)
    if (lock) approved.set(lock.kind, lock)

    return null
  }
  /** A send only waits for the countdown, unless this mode asks for a yes to every step. */
  const clear = async (lock: FoundLock | null): Promise<StepResult | null> => {
    if (entry.driverMode === 'ask' || !lock?.sends) return ask(lock)
    checkStop()
    const callId = crypto.randomUUID()

    if (running) running.asking = callId
    const go = await waitForCountdown(entry, call.callId, callId, tabId, lock.sends)

    checkStop()
    if (!go) return { refused: { ok: false, code: 'declined', error: NOT_COUNTED } }
    approved.set(lock.kind, lock)

    return null
  }

  checkStop()
  let lock = await lockForAction(tabId, action)
  let refusal = entry.driverMode === 'ask' || lock ? await clear(lock) : null

  if (refusal) return refusal
  const run = () =>
    performObservedAction({
      tabId,
      action,
      newLock: async () => {
        checkStop()
        const found = await lockForAction(tabId, action)

        const seen = found && approved.get(found.kind)

        return seen && !found.unverified && !whatChanged(seen, found) ? null : found
      },
      settle: call.params.settle,
      progress: batch?.progress ?? {
        sent: false,
        stopped: () => running?.stopped === true || personHasTab(tabId),
      },
      onCursor:
        tabId === entry.tabId
          ? (x, y, press) => {
              void sendOverlay(tabId, { mode: 'cursor', x, y, press })
            }
          : undefined,
    })
  let outcome = await run()

  // The page became something else after it was checked, such as a button that turned into "Pay".
  while (outcome.lock) {
    lock = outcome.lock
    refusal = await clear(lock)
    if (refusal) return refusal
    outcome = await run()
  }

  if (outcome.sensitiveBlocked) {
    return {
      refused: {
        ok: false,
        code: 'sensitive_field',
        error: SENSITIVE_FIELD,
      },
    }
  }
  for (const opened of outcome.changes?.openedTabs ?? []) {
    await adoptTab(entry.sessionKey, entry.sessionTitle, opened.tabId)
  }
  if (outcome.changes?.openedTabs) await pushSessionTabs(entry)

  return outcome.changes ? { changes: outcome.changes, proof: outcome.proof } : {}
}

async function performBatch(
  entry: PanelEntry,
  call: ExtensionCall,
  tabId: number,
  actions: BatchAction[],
): Promise<ExtensionCallResult> {
  const running = runningBatches.get(call.callId)
  const receivedAt = running?.receivedAt ?? 0
  const stopped = () => running?.stopped !== false
  /** Fields filled since the last click or key, which is what sends them. */
  const filled: Watched[] = []

  const step = async (action: BatchAction): Promise<Omit<StepReport, 'index'>> => {
    const progress = { sent: false, stopped }

    try {
      const { url } = await chrome.tabs.get(tabId)

      if (url && !isWebUrl(url) && action.kind !== 'open' && action.kind !== 'navigate') {
        return { status: 'failed', error: 'Chrome internal pages cannot be inspected.' }
      }
      if (USES_FIELDS.has(action.kind)) {
        for (const field of filled.splice(0)) {
          if (await stillHolds(tabId, field)) continue

          return {
            status: 'failed',
            error:
              'Not sent: a field filled earlier in this batch no longer holds its text. Look at the page again.',
          }
        }
      }
      // A page the last step opened has no banner yet.
      await showWorking(entry, tabId, call.params.label)
      const result = await performStep(entry, call, tabId, action, action.label, {
        progress,
        endsAt: receivedAt + BATCH_END_MS,
      })

      if ('refused' in result) {
        return { status: 'refused', code: result.refused.code, error: result.refused.error }
      }
      if (leavesNoTrace(action.kind)) return { status: 'pressed' }
      if (!result.changes) {
        return {
          status: 'uncertain',
          error: 'It was sent, but the page could not be read after it.',
        }
      }
      const { changes, proof } = result

      if (proof === 'wrong') {
        return {
          status: 'failed',
          error: 'The field does not hold what was sent. Look at it before going on.',
          changes,
        }
      }
      if (proof !== 'confirmed' && proof !== 'changed') {
        return {
          status: 'uncertain',
          error: 'It was sent, but nothing on the page shows that it worked.',
          changes,
        }
      }
      const ref = action.target && 'ref' in action.target ? action.target.ref : undefined

      if (ref && (action.kind === 'fill' || action.kind === 'select')) {
        const sent = (action.kind === 'fill' ? action.text : action.value) ?? ''

        filled.push({ kind: action.kind, ref, sent })
      }

      return { status: proof, changes }
    } catch (error) {
      return {
        status: progress.sent ? 'uncertain' : 'failed',
        error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
      }
    }
  }

  const report = await runActionBatch({
    actions,
    step,
    stopped,
    receivedAt,
    newPage: () => isUnreadPage(tabId),
  })

  // The stop let go of the tab, and a step on its way at that moment may have taken it again.
  if (stopped()) {
    await releaseDebuggerLink(tabId, running?.sessionKey).catch(reportTabLoadFailure)
  }
  const page = stopped() ? null : await lookTab(tabId).catch(() => null)
  const shot =
    page && call.params.includeScreenshot
      ? await captureForCall(call.callId, tabId).catch(() => undefined)
      : undefined

  return {
    ok: true,
    data: { tabId, background: tabId !== entry.tabId, ...report, ...(page ? { page } : {}) },
    ...(shot?.url === page?.url && shot
      ? { screenshotBase64: shot.data, screenshotMimeType: 'image/jpeg' as const }
      : {}),
  }
}

/** After a restart Chrome leaves tabs behind unloaded, and nothing answers there until they load. */
async function loadTab(tabId: number): Promise<void> {
  const until = Date.now() + LOAD_WAIT_MS

  await chrome.tabs.reload(tabId)
  while (Date.now() < until && (await chrome.tabs.get(tabId)).status !== 'complete') await wait(100)
}

async function captureForCall(callId: string, tabId: number) {
  const running = runningBatches.get(callId)

  if (!running || running.stopped) throw new Error('Stopped by the person.')
  const capture = new AbortController()

  running.capture = capture
  const result = await captureTabScreenshot(
    tabId,
    {
      signal: capture.signal,
      mayUse: async () =>
        !running.stopped &&
        running.sessionKey === running.entry.sessionKey &&
        !personHasTab(tabId) &&
        (tabId === running.entry.tabId ||
          isSessionManagedTab(running.sessionKey, tabId) ||
          (await canBorrowTab(tabId))),
    },
    AbortSignal.timeout(CUT_AFTER_MS),
  )

  running.confirmCapture = result.confirm

  return result
}

async function runSerializedTabOp(
  entry: PanelEntry,
  call: ExtensionCall,
  targetTabId: number,
): Promise<ExtensionCallResult> {
  const { op, params } = call
  const tabInfo = await chrome.tabs.get(targetTabId).catch(() => null)

  const isNavAction =
    op === 'act' && (params.action?.kind === 'open' || params.action?.kind === 'navigate')

  if (!tabInfo || (tabInfo.url && !isWebUrl(tabInfo.url) && !isNavAction)) {
    return { ok: false, code: 'unsupported', error: 'Chrome internal pages cannot be inspected.' }
  }

  if (tabInfo.status === 'unloaded') await loadTab(targetTabId)
  entry.working = true
  postToPanel(entry, {
    type: 'working-state',
    working: true,
    label: params.label ?? t('working'),
    tabId: targetTabId,
  })
  await refreshBadges()

  const isBackgroundTab = targetTabId !== entry.tabId

  try {
    if (op !== 'handoff') await showWorking(entry, targetTabId, params.label)

    if (op === 'look') {
      const snapshot = await lookTab(targetTabId)

      return { ok: true, data: { tabId: targetTabId, background: isBackgroundTab, ...snapshot } }
    }

    if (op === 'capture') {
      const captured = await captureForCall(call.callId, targetTabId)

      return {
        ok: true,
        data: {
          tabId: targetTabId,
          background: isBackgroundTab,
          url: captured.url,
          title: captured.title,
        },
        screenshotBase64: captured.data,
        screenshotMimeType: 'image/jpeg',
      }
    }

    if (op === 'devtools') {
      const report = await readTabDevtools(targetTabId, {
        filter: params.filter,
        bodies: params.bodies,
      })

      return { ok: true, data: { tabId: targetTabId, ...report } }
    }

    if (op === 'handoff') {
      await chrome.tabs.update(targetTabId, { active: true }).catch(() => {})
      if (tabInfo.windowId !== undefined) {
        await chrome.windows.update(tabInfo.windowId, { focused: true }).catch(() => {})
      }
      const continued = await waitForUserDecision({
        entry,
        callId: call.callId,
        tabId: targetTabId,
        kind: 'handoff',
        title: t('handoffTitle'),
        detail: params.message ?? t('handoffTitle'),
      })

      if (!continued) return { ok: false, code: 'stopped', error: 'User stopped during handoff.' }
      const fresh = await lookTab(targetTabId)

      return { ok: true, data: { resumed: true, tabId: targetTabId, ...fresh } }
    }

    if (op === 'act') {
      if (entry.driverMode === 'read-only') {
        return { ok: false, code: 'read_only', error: 'Extension is in read-only mode.' }
      }
      if (!params.action) {
        return { ok: false, code: 'unsupported', error: 'Missing action payload.' }
      }
      const step = await performStep(entry, call, targetTabId, params.action, params.label)

      if ('refused' in step) return step.refused
      const snapshot = await lookTab(targetTabId)
      const captured = params.includeScreenshot
        ? await captureForCall(call.callId, targetTabId).catch(() => undefined)
        : undefined
      const screenshotBase64 = captured?.url === snapshot.url ? captured.data : undefined

      return {
        ok: true,
        data: {
          tabId: targetTabId,
          background: isBackgroundTab,
          ...(step.changes ? { changes: step.changes } : {}),
          ...snapshot,
        },
        ...(screenshotBase64
          ? { screenshotBase64, screenshotMimeType: 'image/jpeg' as const }
          : {}),
      }
    }

    if (op === 'act_batch') {
      if (!params.actions?.length) {
        return { ok: false, code: 'unsupported', error: 'Missing actions payload.' }
      }

      return await performBatch(entry, call, targetTabId, params.actions)
    }

    return { ok: false, code: 'unsupported', error: `Unknown op: ${String(op)}` }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)

    recordDiag('error', `Op ${op} failed on tab ${targetTabId}: ${msg}`)

    return { ok: false, error: msg.slice(0, 500) }
  } finally {
    entry.working = false
    postToPanel(entry, { type: 'working-state', working: false, tabId: targetTabId })
    if (activeOverlayTabs.has(targetTabId)) {
      await sendOverlay(targetTabId, { mode: 'clear' })
    }
    await refreshBadges()
    await broadcastDiagnostics()
  }
}

function selectPanelSession(entry: PanelEntry, sessionKey: string): void {
  if (sessionKey === entry.sessionKey) return
  const previous = entry.sessionKey

  for (const run of runningBatches.values()) {
    if (run.entry !== entry) continue
    stopBatch(run)
    if (run.asking) resolveWait(run.asking, false)
  }
  for (const wait of pendingWaits.values()) {
    if (wait.entry === entry) wait.settle(false)
  }
  entry.sessionKey = sessionKey
  entry.borrowedTabs.clear()
  entry.tabAgents.clear()
  if (![...panels.values()].some((panel) => panel.sessionKey === previous)) {
    void releaseDebuggerLinks(previous)
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.sender?.id && port.sender.id !== chrome.runtime.id) {
    port.disconnect()

    return
  }

  if (port.name === STATUS_PORT_NAME) {
    statusPorts.add(port)
    void buildDiagnostics()
      .then((snapshot) => port.postMessage({ type: 'diagnostics', snapshot }))
      .catch(reportTabLoadFailure)
    port.onDisconnect.addListener(() => statusPorts.delete(port))

    return
  }

  if (port.name !== PANEL_PORT_NAME) return

  const entry: PanelEntry = {
    port,
    tabId: null,
    sessionKey: crypto.randomUUID(),
    sessionTitle: 'Mexerica',
    driverMode: 'ask',
    backgroundMode: 'tab-group',
    working: false,
    borrowedTabs: new Set(),
    tabAgents: new Map(),
    tabsRevision: 0,
  }

  panels.set(port, entry)
  recordDiag('info', 'Side panel connected')
  void refreshBadges()
  void broadcastDiagnostics().catch(reportTabLoadFailure)

  port.onMessage.addListener((raw) => {
    const msg = raw as PanelToBgMessage

    if (msg.type === 'panel-init') {
      entry.tabId = msg.tabId
      selectPanelSession(entry, msg.sessionKey)
      entry.sessionTitle = msg.sessionTitle
      entry.driverMode = msg.driverMode
      entry.backgroundMode = msg.backgroundMode
      void pushSessionTabs(entry).catch(reportTabLoadFailure)

      return
    }
    if (msg.type === 'panel-prefs') {
      entry.driverMode = msg.driverMode
      entry.backgroundMode = msg.backgroundMode
      if (msg.sessionTitle) entry.sessionTitle = msg.sessionTitle
      if (msg.sessionKey && msg.sessionKey !== entry.sessionKey) {
        selectPanelSession(entry, msg.sessionKey)
        void pushSessionTabs(entry).catch(reportTabLoadFailure)
      }

      return
    }
    if (msg.type === 'execute-call') {
      const { callId } = msg.call

      // Known from its arrival, so a stop also reaches work still waiting for its tab.
      const run: RunningBatch = {
        entry,
        sessionKey: entry.sessionKey,
        stopped: false,
        receivedAt: Date.now(),
      }

      heardCalls.add(callId)
      runningBatches.set(callId, run)
      void executeExtensionCall(entry, msg.call)
        .catch((): ExtensionCallResult => ({
          ok: false,
          error: 'Chrome could not finish this step.',
        }))
        .then(async (result) => {
          const { screenshotBase64: _image, screenshotMimeType: _mime, ...withoutImage } = result
          const valid = !_image || (await run.confirmCapture?.().catch(() => false))
          const output = run.released
            ? TAB_RELEASED
            : run.sessionKey === entry.sessionKey
              ? run.stopped
                ? msg.call.op === 'capture'
                  ? { ok: false, error: 'Stopped by the person.' }
                  : withoutImage
                : valid
                  ? result
                  : msg.call.op === 'capture'
                    ? { ok: false, error: 'Chrome could not finish this step.' }
                    : withoutImage
              : { ok: false, error: 'The side panel changed conversations.' }

          postToPanel(entry, { type: 'call-result', callId, result: output })
        })
        .finally(() => runningBatches.delete(callId))

      return
    }
    if (msg.type === 'cancel-call') {
      const batch = runningBatches.get(msg.callId)

      if (batch) stopBatch(batch)
      resolveWait(batch?.asking ?? msg.callId, false)
      // The restart forgot the tabs of that call. A conversation still at work keeps them.
      if (
        !heardCalls.has(msg.callId) &&
        ![...runningBatches.values()].some((run) => run.sessionKey === entry.sessionKey)
      ) {
        void releaseDebuggerLinks(entry.sessionKey).catch(reportTabLoadFailure)
      }

      return
    }
    if (msg.type === 'stop-session') {
      void stopSessionWork(entry.sessionKey, entry.tabId).catch(reportTabLoadFailure)

      return
    }
    if (msg.type === 'stop-all') {
      void stopAllWork()

      return
    }
    if (msg.type === 'approval-reply') {
      resolveWait(msg.callId, msg.approved)

      return
    }
    if (msg.type === 'countdown-reply') {
      resolveWait(msg.callId, msg.go)

      return
    }
    if (msg.type === 'handoff-continue') {
      resolveWait(msg.callId, true)

      return
    }
    if (msg.type === 'list-session-tabs') {
      void pushSessionTabs(entry).catch(reportTabLoadFailure)

      return
    }
    if (msg.type === 'take-tab' || msg.type === 'return-tab') {
      void changeTabControl(entry, msg)
        .catch(() => false)
        .then(async (ok) => {
          await pushAllTabs()
          if (entry.sessionKey !== msg.sessionKey) return
          postToPanel(entry, {
            type: 'tab-control-result',
            sessionKey: msg.sessionKey,
            requestId: msg.requestId,
            ok,
          })
        })

      return
    }
    if (msg.type === 'close-session-tabs') {
      void closeSessionTabs(entry.sessionKey)
        .then(() => pushSessionTabs(entry))
        .catch(reportTabLoadFailure)

      return
    }
    if (msg.type === 'focus-tab') {
      const { sessionKey } = entry

      void primaryTabOf(entry)
        .then((primary) => panelTabs(entry, primary))
        .then((tabs) => {
          if (sessionKey === entry.sessionKey && tabs.some((tab) => tab.tabId === msg.tabId)) {
            void focusTab(msg.tabId).catch(() => {})
          }
        })
        .catch(reportTabLoadFailure)
    }
  })

  port.onDisconnect.addListener(() => {
    panels.delete(port)
    recordDiag('info', 'Side panel closed; releasing debuggers')
    void stopSessionWork(entry.sessionKey, entry.tabId).catch(reportTabLoadFailure)
  })
})

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !raw || typeof raw !== 'object') return
  const msg = raw as Record<string, unknown>

  if (msg.type === 'x-mentions-config') {
    void Promise.all([loadSettings(), xMentionsAccount()])
      .then(([s, account]) =>
        sendResponse({
          enabled: account !== null,
          handles: parseXHandles(s.xMentionsHandles),
        }),
      )
      .catch(() => sendResponse({ enabled: false, handles: parseXHandles(undefined) }))

    return true
  }

  if (msg.type === 'x-mention-captured' && msg.payload && typeof msg.payload === 'object') {
    const senderUrl = sender.tab?.url ?? sender.url ?? ''

    if (!/^https:\/\/(www\.)?(x|twitter)\.com\//i.test(senderUrl)) return
    const sanitized = sanitizeXMentionPayload(msg.payload)

    if (!sanitized) return
    const senderTabId = sender.tab?.id

    void (async () => {
      const account = await xMentionsAccount().catch(() => null)

      if (!account) return
      const pending: PendingXMention = {
        id: crypto.randomUUID(),
        ...(senderTabId !== undefined ? { tabId: senderTabId } : {}),
        account,
        payload: sanitized,
      }

      await enqueuePendingXMention(pending)
      // The person may have signed out while it was being saved.
      const now = await xMentionsAccount().catch(() => null)

      if (now !== account) return keepXMentionsOf(now)
      recordDiag('info', `Captured X mention (${pending.payload.posts.length} posts)`)
      const targetPanel =
        senderTabId !== undefined
          ? [...panels.values()].find((p) => p.tabId === senderTabId || p.tabId === null)
          : [...panels.values()][0]

      if (targetPanel) {
        postToPanel(targetPanel, { type: 'x-mention-ready', mentionId: pending.id })
      } else if (senderTabId !== undefined) {
        await chrome.sidePanel
          .setOptions({
            tabId: senderTabId,
            path: `panel.html?tab=${senderTabId}`,
            enabled: true,
          })
          .catch(() => {})
        await chrome.sidePanel.open({ tabId: senderTabId }).catch(() => {})
        await setToolbarBadge('working', senderTabId)
      }
      const settings = await loadSettings().catch(() => null)

      if (settings?.notifications) {
        setLocale(settings.language)
        await maybeNotifyUser(true, `x-${pending.id}`, t('appName'), t('xMentionReceived'))
      }
    })()

    return
  }

  if (msg.__mexericaOverlay === 1) {
    const senderTabId = sender.tab?.id

    if (msg.type === 'stop') {
      if (senderTabId !== undefined) {
        const ownerKey = ownerSessionOfTab(senderTabId)
        const matchingPanel = [...panels.values()].find(
          (p) => p.tabId === senderTabId || (ownerKey !== undefined && p.sessionKey === ownerKey),
        )

        if (matchingPanel) {
          void stopSessionWork(matchingPanel.sessionKey, matchingPanel.tabId).catch(
            reportTabLoadFailure,
          )

          return
        }
      }
      void stopAllWork()
    } else if (msg.type === 'approval' && typeof msg.callId === 'string') {
      resolveWait(msg.callId, msg.approved === true, senderTabId)
    } else if (msg.type === 'handoff-continue' && typeof msg.callId === 'string') {
      resolveWait(msg.callId, true, senderTabId)
    }
  }
})
