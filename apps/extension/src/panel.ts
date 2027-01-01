// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MexericaApiError, MexericaClient } from './api/mexerica-client'
import { installMexericaAnnotator } from './content/annotator'
import { probeFrameworkAtPoint } from './content/framework-probe'
import { readCurrentPageInTab } from './content/read-page'
import { setDetectCode } from './mexerica/detected-code'
import { chromeFilesNote, takenFromPage } from './mexerica/chrome-files'
import { compactCommand, compactConversation, renewalCard } from './mexerica/compact'
import { answeredSince, HAND_OVER_MS, wasHandedOver } from './mexerica/handed-over'
import { createMentionsNotice, mentionsNoticeDue } from './mexerica/mentions-notice'
import { checkConversation, checkNewChat, REFUSED_CALL } from './mexerica/model-check'
import { modelAllowed } from '../../../packages/model-policy/src/model-policy'
import { composerKeyAction, readComposerSendKeyMode } from './mexerica/composer-send'
import { compositeAnnotatedScreenshot } from './panel/annotate-canvas'
import {
  assignAttachmentTags,
  formatAttachmentTagLegend,
  formatFileSize,
  joinAttachmentBlocks,
  MAX_ATTACHMENTS,
} from './panel/attachments'
import { ExtensionServerBridge } from './panel/bridge'
import { renderBrowserTabs } from './panel/browser-tabs'
import { applyChatSseFrame, createStreamTurnState, toChatWireMessage } from './panel/chat-stream'
import { renderMessagesList } from './panel/chat-view'
import { startVoiceRecording } from './panel/voice'
import { MEXERICA_SYMBOL_SVG } from './shared/brand'
import { createAccessCard } from './shared/access-card'
import { mountMexericaAuthView } from './shared/auth-view'
import { createBotAvatarElement } from './shared/bot-avatars'
import { currentLocale, setLocale, t } from './shared/i18n'
import { createBrandWordmark, ICONS } from './shared/icons'
import {
  cleanPageRead,
  formatPageContextForPrompt,
  isWebUrl,
  panelSessionKey,
  PANEL_PORT_NAME,
} from './shared/protocol'
import {
  accountKey,
  applyTheme,
  loadAuth,
  loadSettings,
  saveAuth,
  saveSettings,
} from './shared/storage'
import {
  formatXThreadPrompt,
  readPendingXMentions,
  removePendingXMention,
  X_MENTION_STORAGE_KEY,
  xBotAckRequest,
} from './shared/x-mentions'

import type { XBotAckRequest } from './shared/x-mentions'
import type {
  ChatMessage,
  ChatMessagePart,
  ConversationSummary,
  DownloadTransferGroup,
  RuntimeSummary,
  SessionConfigOption,
  TeamSummary,
  TransferUploadPart,
  ServerApprovalCard,
} from './api/mexerica-client'
import type { ModelVerdict } from './mexerica/model-check'
import type { BridgeStatus } from './panel/bridge'
import type { StreamTurnState } from './panel/chat-stream'
import type { ApprovalCardData } from './panel/chat-view'
import type { VoiceRecorder, VoiceTake } from './panel/voice'
import type {
  BackgroundMode,
  BgToPanelMessage,
  DriverMode,
  FrameworkInfo,
  ManagedTabInfo,
  PageAnnotation,
  PageRead,
  PageViewport,
  PanelToBgMessage,
} from './shared/protocol'
import type { ExtensionSettings, StoredAuth } from './shared/storage'

type PendingAttachment = {
  name: string
  mimeType: string
  mediaType: string
  blob: Blob
  size: number
  tag?: string
  previewUrl?: string
  /** It shows, or came from, a page open in Chrome. */
  fromChrome?: true
}

/** A message that never left for the server; `key` is the chat it was written in. */
type UnsentMessage = {
  key: string
  /** The chat and its team; no chat name means a new one. */
  chat: string
  team: string
  text: string
  page: PageRead | null
  files: PendingAttachment[]
}

type ActiveRunContext = {
  token: string
  teamId: string
  sessionId: string
  streamId: string
  abort: AbortController
  state: StreamTurnState
  statusNotice: string
}

const root = document.getElementById('root') as HTMLElement
const tabParam = Number(new URLSearchParams(location.search).get('tab'))
const boundTabId: number | null = Number.isInteger(tabParam) && tabParam > 0 ? tabParam : null
const linkId = crypto.randomUUID()

let settings: ExtensionSettings
let auth: StoredAuth | null = null
let client: MexericaClient | null = null
let teams: TeamSummary[] = []
let activeTeamId = ''
let bergaSessionId = ''
let bergaNeedsComputer = false
let bots: ConversationSummary[] = []
let conversations: ConversationSummary[] = []
let convPopoverOpen = false
let activeSessionId: string = crypto.randomUUID()
let isExistingConversation = false
let runtimes: RuntimeSummary[] = []
let activeRuntimeId = ''
let conversationLockedRuntimeId = ''
let modelConfigOptions: SessionConfigOption[] = []
let selectedModelValue = ''
let messages: ChatMessage[] = []
let downloadGroups: DownloadTransferGroup[] = []

let activeRun: ActiveRunContext | null = null
let browserApprovals: ApprovalCardData[] = []
let loadedServerApprovals: ApprovalCardData[] = []
let pendingHandoffs: { callId: string; message: string }[] = []
let bridgeStatus: BridgeStatus = 'disconnected'
let bgPortConnected = false
let managedTabs: ManagedTabInfo[] = []
/** Kept while this panel is open: a change of language draws the panel again. */
let mentionsNotice = false
/** The refusal shown last; the banner offers another model while it says that. */
let modelRefusal = ''
let tabsSessionKey = ''
let tabsListOpen = false
let tabControlError = ''
let allowedPrimaryTab: number | null = null
const tabControlRequests = new Map<number, string>()
let workingLabel = ''

let attachedPage: PageRead | null = null
let attachedFiles: PendingAttachment[] = []
/** Kept until their own chat is open again: they belong to one account, team and conversation. */
let unsentMessages: UnsentMessage[] = []
let annotating = false
let annotatedTabId: number | null = null
const frameworkByPin = new Map<number, FrameworkInfo>()
let recorder: VoiceRecorder | null = null
let voiceState: 'idle' | 'starting' | 'recording' | 'transcribing' = 'idle'
let voiceContextGen = 0
let voiceFrameId: number | null = null
let voiceWaveSamples: number[] = []
let lastVoiceSampleAt = 0
let dragDepth = 0
let workspaceLoadGen = 0
let conversationLoadGen = 0
let modelLoadGen = 0
let claimingXMention = false
let errorBanner = ''
let stopShownAt = 0
let initGen = 0
/** What `/compact` said last in each conversation (MEP-1981). */
const compactNotices = new Map<
  string,
  { text: string; running?: boolean; question?: HTMLElement }
>()
let storageListenerInstalled = false
let tabSyncListenerInstalled = false
let tabSyncTimer: ReturnType<typeof setTimeout> | null = null

let bgPort: chrome.runtime.Port | null = null
let bgReconnectTimer: ReturnType<typeof setTimeout> | null = null
let bgReconnectBackoff = 500

function currentSessionKey(): string {
  const panel = boundTabId !== null ? `tab-${boundTabId}` : `link-${linkId}`

  return panelSessionKey(panel, [auth ? accountKey(auth) : null, activeTeamId, activeSessionId])
}

function currentConversationTitle(): string {
  if (bergaSessionId && activeSessionId === bergaSessionId) return t('bergaName')

  return (
    bots.find((b) => b.sessionId === activeSessionId)?.title ||
    conversations.find((c) => c.sessionId === activeSessionId)?.title ||
    'Mexerica'
  )
}

function activeEntityInfo():
  | {
      sessionId: string
      name: string
      avatar?: string
      avatarBackground?: string
      berga?: boolean
    }
  | undefined {
  if (bergaSessionId && activeSessionId === bergaSessionId) {
    return { sessionId: bergaSessionId, name: t('bergaName'), berga: true }
  }
  const bot = bots.find((b) => b.sessionId === activeSessionId)

  if (!bot) return undefined

  return {
    sessionId: bot.sessionId,
    name: bot.title || bot.sessionId.slice(0, 8),
    avatar: bot.avatar,
    avatarBackground: bot.avatarBackground,
  }
}

function postBg(msg: PanelToBgMessage): boolean {
  if (!bgPort) return false
  try {
    bgPort.postMessage(msg)

    return true
  } catch {
    bgPortConnected = false
    updateStatusIndicator()

    return false
  }
}

function connectBgPort(): void {
  if (bgReconnectTimer) {
    clearTimeout(bgReconnectTimer)
    bgReconnectTimer = null
  }
  try {
    const port = chrome.runtime.connect({ name: PANEL_PORT_NAME })

    bgPort = port
    bgPortConnected = true
    bgReconnectBackoff = 500
    updateStatusIndicator()

    port.onMessage.addListener((raw) => {
      handleBgMessage(raw as BgToPanelMessage)
    })

    port.onDisconnect.addListener(() => {
      if (bgPort === port) bgPort = null
      bgPortConnected = false
      allowedPrimaryTab = null
      if (tabControlRequests.size > 0) {
        tabControlRequests.clear()
        tabControlError = t('tabControlNotConfirmed')
        renderTabsBar()
      }
      void bridge.syncMeta({ tabId: undefined })
      updateStatusIndicator()
      const delay = bgReconnectBackoff

      bgReconnectBackoff = Math.min(8000, bgReconnectBackoff * 2)
      bgReconnectTimer = setTimeout(() => {
        connectBgPort()
        if (auth && activeTeamId) sendPanelInitToBg()
      }, delay)
    })
  } catch {
    bgPortConnected = false
    updateStatusIndicator()
  }
}

/** Must reach the background before any call: without it the panel has no tab of its own there. */
function sendPanelInitToBg(): void {
  if (!settings) return
  resetTabsForSession()
  postBg({
    type: 'panel-init',
    tabId: boundTabId,
    sessionKey: currentSessionKey(),
    sessionTitle: currentConversationTitle(),
    driverMode: settings.driverMode,
    backgroundMode: settings.backgroundMode,
  })
}

/** The background restarts on its own: what cannot wait for the next try connects again now. */
function ensureBgPort(): void {
  if (bgPortConnected) return
  connectBgPort()
  sendPanelInitToBg()
}

/** Calls whose model is being confirmed; a stop reaches them here, before the background knows them. */
const checkingCalls = new Set<string>()
/** A read that hangs must not hold the steps of the other conversations. */
const CHECK_WAIT_MS = 10_000
let lastCheck: Promise<unknown> = Promise.resolve()

function stopSessionWork(): void {
  for (const callId of checkingCalls) {
    void bridge.reply(callId, { ok: false, code: 'stopped', error: 'The person stopped this.' })
  }
  checkingCalls.clear()
  postBg({ type: 'stop-session' })
}

const bridge = new ExtensionServerBridge(linkId, {
  onCall: async (call) => {
    checkingCalls.add(call.callId)
    const before = lastCheck
    const check = client
      ? Promise.race([
          checkConversation(client, activeTeamId, call.sessionId),
          new Promise<'unknown'>((resolve) => {
            setTimeout(resolve, CHECK_WAIT_MS, 'unknown')
          }),
        ])
      : Promise.resolve('unknown' as const)

    lastCheck = Promise.all([before, check])
    // Calls go on in the order they came, however long each check takes.
    await before
    const verdict = await check

    // Stopped or cancelled meanwhile.
    if (!checkingCalls.delete(call.callId)) return
    if (verdict !== 'allowed') {
      if (call.sessionId === activeSessionId) showModelRefusal(verdict)
      void bridge.reply(call.callId, {
        ok: false,
        code: 'unsupported',
        error: REFUSED_CALL[verdict],
      })

      return
    }
    ensureBgPort()
    postBg({ type: 'execute-call', call })
  },
  onCancel: (callId) => {
    checkingCalls.delete(callId)
    ensureBgPort()
    postBg({ type: 'cancel-call', callId })
  },
  onStatus: (status) => {
    bridgeStatus = status
    updateStatusIndicator()
  },
})

function handleBgMessage(msg: BgToPanelMessage): void {
  if (msg.type === 'call-result' || msg.type === 'wait-settled') {
    browserApprovals = browserApprovals.filter((a) => a.callId !== msg.callId)
    pendingHandoffs = pendingHandoffs.filter((h) => h.callId !== msg.callId)
    if (msg.type === 'call-result') void bridge.reply(msg.callId, msg.result)
    refreshChatArea()

    return
  }
  if (msg.type === 'countdown-needed') {
    const { callId, of, what, to } = msg

    void bridge.countdown(of, { what, to }).then((go) => {
      postBg({ type: 'countdown-reply', callId, go })
    })

    return
  }
  if (msg.type === 'working-state') {
    workingLabel = msg.working ? (msg.label ?? t('working')) : ''
    updateWorkingBanner()

    return
  }
  if (msg.type === 'approval-needed') {
    const card: ApprovalCardData = {
      callId: msg.callId,
      kind: 'browser',
      title: msg.title,
      detail: msg.detail,
    }

    browserApprovals = [...browserApprovals.filter((a) => a.callId !== msg.callId), card]
    refreshChatArea()

    return
  }
  if (msg.type === 'handoff-needed') {
    pendingHandoffs = [
      ...pendingHandoffs.filter((h) => h.callId !== msg.callId),
      { callId: msg.callId, message: msg.message },
    ]
    refreshChatArea()

    return
  }
  if (msg.type === 'session-tabs') {
    if (msg.sessionKey !== currentSessionKey()) return
    resetTabsForSession()
    managedTabs = msg.tabs.filter((tab) => tab.control || isWebUrl(tab.url))
    allowedPrimaryTab = msg.availablePrimary
    renderTabsBar()
    scheduleTabMetaSync()

    return
  }
  if (msg.type === 'tab-control-result') {
    if (msg.sessionKey !== currentSessionKey()) return
    for (const [tabId, requestId] of tabControlRequests) {
      if (requestId !== msg.requestId) continue
      tabControlRequests.delete(tabId)
      tabControlError = msg.ok ? '' : t('tabControlNotConfirmed')
      renderTabsBar()
    }

    return
  }
  if (msg.type === 'x-mention-ready') {
    void consumePendingXMention(msg.mentionId)
  }
}

connectBgPort()

chrome.runtime.onMessage.addListener((raw, sender) => {
  if (sender.id !== chrome.runtime.id || !raw || typeof raw !== 'object') return
  const msg = raw as Record<string, unknown>

  if (msg.__mexericaAnnotate !== 1) return
  if (boundTabId !== null && sender.tab?.id !== boundTabId) return

  if (msg.type === 'pin-added' && typeof msg.x === 'number' && typeof msg.y === 'number') {
    const idx = typeof msg.index === 'number' ? msg.index : 0
    const tabId = sender.tab?.id

    if (tabId && idx > 0) {
      void chrome.scripting
        .executeScript({
          target: { tabId },
          func: probeFrameworkAtPoint,
          args: [msg.x, msg.y],
          world: 'MAIN',
        })
        .then((res) => {
          const fw = res[0]?.result

          if (fw) frameworkByPin.set(idx, fw)
        })
        .catch(() => {})
    }

    return
  }

  if (msg.type === 'cancelled') {
    annotating = false
    frameworkByPin.clear()
    renderComposerTray()

    return
  }

  if (msg.type === 'capture-requested' && sender.tab?.id) {
    void finishAnnotationCapture(sender.tab.id, msg.snapshot as Record<string, unknown>)
  }
})

window.addEventListener('unload', () => {
  cancelActiveVoice()
  detachActiveRunUiOnly()
  bridge.stop()
  stopSessionWork()
})

async function destroyAnnotatorInTab(tabId: number): Promise<void> {
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: () => {
        const w = window as unknown as { __mexericaAnnotator?: { destroy: () => void } }

        w.__mexericaAnnotator?.destroy()
      },
      world: 'ISOLATED',
    })
    .catch(() => {})
}

async function finishAnnotationCapture(
  tabId: number,
  rawSnapshot: Record<string, unknown>,
): Promise<void> {
  const startClient = client

  try {
    const tab = await chrome.tabs.get(tabId)

    if (!tab.active) {
      await chrome.tabs.update(tabId, { active: true }).catch(() => {})
      const refreshed = await chrome.tabs.get(tabId).catch(() => null)

      if (!refreshed?.active) {
        throw new Error(t('tabSwitchedError'))
      }
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const w = window as unknown as {
          __mexericaAnnotator?: { setHiddenForCapture: (h: boolean) => void }
        }

        w.__mexericaAnnotator?.setHiddenForCapture(true)
      },
      world: 'ISOLATED',
    })
    await new Promise((r) => setTimeout(r, 60))

    const shot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 82 })

    const rawAnnotations = Array.isArray(rawSnapshot.annotations)
      ? (rawSnapshot.annotations as PageAnnotation[]).map((pin) => ({
          ...pin,
          ...(frameworkByPin.has(pin.index) ? { framework: frameworkByPin.get(pin.index) } : {}),
        }))
      : []
    const cleaned = cleanPageRead({ ...rawSnapshot, annotations: rawAnnotations })
    const viewport = (rawSnapshot.viewport as PageViewport | undefined) ?? {
      width: 1280,
      height: 800,
    }

    if (cleaned?.annotations && cleaned.annotations.length > 0) {
      const annotatedUrl = await compositeAnnotatedScreenshot({
        screenshotDataUrl: shot,
        annotations: cleaned.annotations,
        viewport,
      })
      const blob = dataUrlToBlob(annotatedUrl, 'image/jpeg')

      if (client !== startClient) return
      attachedPage = cleaned
      attachedFiles.push({
        name: `mexerica-anotacoes-${Date.now()}.jpg`,
        mimeType: 'image/jpeg',
        mediaType: 'image/jpeg',
        blob,
        size: blob.size,
        previewUrl: annotatedUrl,
        fromChrome: true,
      })
      syncAttachmentTags()
    }
  } catch (err) {
    errorBanner = err instanceof Error ? err.message : String(err)
  } finally {
    await destroyAnnotatorInTab(tabId)
    annotating = false
    frameworkByPin.clear()
    renderComposerTray()
    updateErrorBanner()
  }
}

async function resolveCurrentTab(): Promise<chrome.tabs.Tab | null> {
  if (boundTabId !== null) {
    return chrome.tabs.get(boundTabId).catch(() => null)
  }
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true })

  return active ?? null
}

function installStorageSyncListener(): void {
  if (storageListenerInstalled) return
  storageListenerInstalled = true
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return
    const authChange = changes['mexerica.auth']
    const settingsChange = changes['mexerica.settings']
    const xMentionChange = changes[X_MENTION_STORAGE_KEY]

    if (xMentionChange?.newValue) {
      void consumePendingXMention()
    }

    if (authChange) {
      const nextAuth = (authChange.newValue as StoredAuth | undefined) ?? null
      const prevToken = auth?.token ?? null
      const prevServer = auth?.serverUrl ?? null

      if (!nextAuth) {
        leaveSession()
        renderAuthScreen()

        return
      }
      if (nextAuth.token !== prevToken || nextAuth.serverUrl !== prevServer) {
        void init()

        return
      }
    }

    if (settingsChange?.newValue) {
      const prev = settings
      const next = { ...settings, ...(settingsChange.newValue as Partial<ExtensionSettings>) }

      settings = next
      setLocale(next.language)
      applyTheme(next.theme)

      if (
        prev &&
        (prev.driverMode !== next.driverMode || prev.backgroundMode !== next.backgroundMode)
      ) {
        const drvSel = document.getElementById('sel-driver') as HTMLSelectElement | null
        const bgSel = document.getElementById('sel-bg') as HTMLSelectElement | null

        if (drvSel) drvSel.value = next.driverMode
        if (bgSel) bgSel.value = next.backgroundMode
        postBg({
          type: 'panel-prefs',
          driverMode: next.driverMode,
          backgroundMode: next.backgroundMode,
        })
        void bridge.syncMeta({
          driverMode: next.driverMode,
          backgroundMode: next.backgroundMode,
        })
      }

      if (prev && prev.browserAccess !== next.browserAccess) renderAccessCard()

      if (prev && prev.language !== next.language) {
        if (auth) renderMainShell()
        else renderAuthScreen()
      }

      if (prev && auth && prev.serverUrl !== next.serverUrl && next.serverUrl !== auth.serverUrl) {
        // Server changed in Options; sign out stale token bound to the old server.
        detachActiveRunUiOnly()
        bridge.stop()
        stopSessionWork()
        void saveAuth(null)
      }
    }
  })
}

function scheduleTabMetaSync(): void {
  if (tabSyncTimer) clearTimeout(tabSyncTimer)
  tabSyncTimer = setTimeout(() => {
    tabSyncTimer = null
    void resolveCurrentTab().then((tab) => {
      if (!client || !activeTeamId) return
      void bridge.syncMeta({
        ...pageMetaForAgent(tab),
      })
    })
  }, 250)
}

function installTabSyncListener(): void {
  if (tabSyncListenerInstalled) return
  tabSyncListenerInstalled = true
  chrome.tabs.onActivated.addListener((info) => {
    if (boundTabId !== null && info.tabId !== boundTabId) return
    postBg({ type: 'list-session-tabs' })
  })
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (boundTabId !== null) {
      if (tabId !== boundTabId) return
    } else if (!tab.active) {
      return
    }
    if (changeInfo.url || changeInfo.title || changeInfo.status === 'complete') {
      postBg({ type: 'list-session-tabs' })
    }
  })
}

/**
 * The address and title stay out: the server tells them to every Agent the person writes to, on any
 * model. An Agent reads them when it looks at the page.
 */
function pageMetaForAgent(tab: chrome.tabs.Tab | null) {
  const mayRead =
    bgPortConnected &&
    tabsSessionKey === currentSessionKey() &&
    tab !== null &&
    tab.id === allowedPrimaryTab &&
    !tabControlRequests.has(allowedPrimaryTab)

  return { tabId: mayRead ? tab.id : undefined }
}

/** Nothing of a session stays for the next one: neither its work nor what was prepared in it. */
function leaveSession(): void {
  initGen += 1
  workspaceLoadGen += 1
  modelLoadGen += 1
  if (client) {
    bridge.stop()
    stopSessionWork()
  }
  auth = null
  client = null
  cancelActiveVoice()
  if (annotatedTabId !== null) void destroyAnnotatorInTab(annotatedTabId)
  annotatedTabId = null
  annotating = false
  frameworkByPin.clear()
  teams = []
  activeTeamId = ''
  bergaSessionId = ''
  bergaNeedsComputer = false
  bots = []
  conversations = []
  runtimes = []
  activeRuntimeId = ''
  modelConfigOptions = []
  browserApprovals = []
  pendingHandoffs = []
  managedTabs = []
  tabsSessionKey = ''
  tabControlRequests.clear()
  tabControlError = ''
  allowedPrimaryTab = null
  workingLabel = ''
  errorBanner = ''
  compactNotices.clear()
  unsentMessages = []
  attachedPage = null
  attachedFiles = []
  startFreshConversationState()
}

async function init(): Promise<void> {
  const gen = ++initGen

  installStorageSyncListener()
  installTabSyncListener()
  settings = await loadSettings()
  setLocale(settings.language)
  applyTheme(settings.theme)
  const savedAuth = await loadAuth()

  // Another sign-in or a sign-out took over meanwhile.
  if (gen !== initGen) return
  if (client) root.replaceChildren()
  leaveSession()
  auth = savedAuth
  if (!auth) {
    renderAuthScreen()

    return
  }

  const session = new MexericaClient(auth.serverUrl, auth.token, currentLocale())

  client = session
  try {
    const found = await session.listTeams()

    if (client !== session) return
    teams = found
  } catch (err) {
    if (client !== session) return
    if (err instanceof MexericaApiError && err.status === 401) {
      await saveAuth(null)
      leaveSession()
      renderAuthScreen('Sessão expirada. Entre novamente.')

      return
    }
    errorBanner = err instanceof Error ? err.message : String(err)
  }

  activeTeamId = teams.find((tm) => tm.id === settings.lastTeamId)?.id ?? teams[0]?.id ?? ''
  if (activeTeamId) {
    await loadWorkspaceData(activeTeamId)
  }
  // Signed out or in again elsewhere while loading: that one shows its own screen.
  if (client !== session) return

  renderMainShell()
  await connectBridgeAndBg()
  void consumePendingXMention()
}

async function loadWorkspaceData(teamId: string): Promise<void> {
  if (!client) return
  const wsGen = ++workspaceLoadGen

  detachActiveRunUiOnly()
  const [bergaRes, botList, convs, rts] = await Promise.all([
    client.openBergaChat(teamId).catch(() => null),
    client.listBots(teamId).catch(() => []),
    client.listConversations(teamId).catch(() => []),
    client.listRuntimes(teamId).catch(() => []),
  ])

  if (wsGen !== workspaceLoadGen || activeTeamId !== teamId) return

  bergaSessionId = bergaRes && 'sessionId' in bergaRes ? bergaRes.sessionId : ''
  bergaNeedsComputer = Boolean(bergaRes && 'needsComputer' in bergaRes)

  const filteredBots = botList.filter((b) => b.sessionId !== bergaSessionId && !b.berga)
  const botIds = new Set(filteredBots.map((b) => b.sessionId))

  bots = filteredBots
  conversations = convs.filter(
    (c) => c.sessionId !== bergaSessionId && !c.berga && !botIds.has(c.sessionId) && !c.avatar,
  )
  runtimes = rts
  activeRuntimeId =
    settings.lastRuntimeId && runtimes.some((r) => r.id === settings.lastRuntimeId)
      ? settings.lastRuntimeId
      : ''

  // Berga is the default conversation whenever available in this workspace.
  if (bergaSessionId) {
    await openExistingConversation(bergaSessionId, teamId)
  } else if (
    settings.lastSessionId &&
    [...bots, ...conversations].some((c) => c.sessionId === settings.lastSessionId)
  ) {
    await openExistingConversation(settings.lastSessionId, teamId)
  } else if (bots.length > 0) {
    await openExistingConversation(bots[0]!.sessionId, teamId)
  } else {
    startFreshConversationState()
    void refreshModelOptions()
  }
}

function startFreshConversationState(): void {
  conversationLoadGen += 1
  detachActiveRunUiOnly()
  activeSessionId = crypto.randomUUID()
  isExistingConversation = false
  conversationLockedRuntimeId = ''
  messages = []
  downloadGroups = []
  loadedServerApprovals = []
  selectedModelValue = ''
  returnUnsentMessages()
}

async function openExistingConversation(sessionId: string, teamId: string): Promise<boolean> {
  if (!client) return false
  const convGen = ++conversationLoadGen

  detachActiveRunUiOnly()
  activeSessionId = sessionId
  isExistingConversation = true
  loadedServerApprovals = []

  const [loaded, downloads] = await Promise.all([
    client.getConversation(sessionId, teamId).catch(() => null),
    client.listConversationDownloads(teamId, sessionId).catch(() => []),
  ])

  if (convGen !== conversationLoadGen || activeTeamId !== teamId || activeSessionId !== sessionId) {
    return false
  }

  messages = loaded?.messages ?? []
  returnUnsentMessages()
  downloadGroups = downloads
  conversationLockedRuntimeId = loaded?.runtimeId ?? ''
  if (loaded) showWaitingApprovals(loaded.approvalCards)
  // Not awaited: the chat shows now, and the model picker fills when its list arrives.
  void refreshModelOptions()
  if (loaded && !loaded.runtimeId) void placeLegacyConversation(sessionId, teamId, convGen)

  if (loaded?.activeRun?.streamId) {
    void attachToActiveServerRun(teamId, sessionId, loaded.activeRun.streamId, 0)
  }

  return true
}

function showWaitingApprovals(cards: ServerApprovalCard[] = []): void {
  loadedServerApprovals = cards
    .filter((c) => c.status === 'waiting')
    .map((c) => ({
      callId: c.toolCallId,
      kind: 'server' as const,
      title: c.title || t('serverApprovalTitle'),
      detail: c.summary || c.toolCallId,
      waitId: c.waitId,
    }))
}

/** Only a live read assigns a computer to a legacy Task without one; its models exist after that. */
async function placeLegacyConversation(
  sessionId: string,
  teamId: string,
  convGen: number,
): Promise<void> {
  const live = await client
    ?.getConversation(sessionId, teamId, { omitMessages: true, live: true })
    .catch(() => null)

  if (!live || convGen !== conversationLoadGen) return
  if (activeTeamId !== teamId || activeSessionId !== sessionId) return
  if (live.runtimeId) conversationLockedRuntimeId = live.runtimeId
  await refreshModelOptions()
}

async function refreshModelOptions(): Promise<void> {
  const mGen = ++modelLoadGen
  const targetTeam = activeTeamId
  const targetSession = activeSessionId

  modelConfigOptions = []
  if (!client || !targetTeam) {
    populateRuntimeAndModelSelectors()

    return
  }
  try {
    if (isExistingConversation) {
      const cfg = await client.getConversationModelConfig(targetSession, targetTeam)

      if (
        mGen !== modelLoadGen ||
        activeTeamId !== targetTeam ||
        activeSessionId !== targetSession
      ) {
        return
      }
      modelConfigOptions = cfg.options ?? []
      const modelOpt = modelConfigOptions.find((o) => o.kind === 'model')

      selectedModelValue = modelOpt?.currentValue ?? ''
    } else {
      const runtimeForCatalog =
        activeRuntimeId || runtimes.find((r) => r.online)?.id || runtimes[0]?.id

      if (runtimeForCatalog) {
        const cfg = await client.getRuntimeModelConfig(targetTeam, runtimeForCatalog)

        if (mGen !== modelLoadGen || activeTeamId !== targetTeam || isExistingConversation) {
          return
        }
        modelConfigOptions = cfg.options ?? []
        const modelOpt = modelConfigOptions.find((o) => o.kind === 'model')

        if (
          selectedModelValue &&
          !modelOpt?.options.some((choice) => choice.value === selectedModelValue)
        ) {
          selectedModelValue = ''
        }
      }
    }
  } catch {
    if (mGen !== modelLoadGen) return
    modelConfigOptions = []
  }
  populateRuntimeAndModelSelectors()
}

async function connectBridgeAndBg(): Promise<void> {
  if (!client || !activeTeamId) return
  sendPanelInitToBg()
  bridge.start(client, {
    teamId: activeTeamId,
    sessionId: activeSessionId,
    driverMode: settings.driverMode,
    backgroundMode: settings.backgroundMode,
  })
}

function renderAuthScreen(initialError = ''): void {
  root.replaceChildren()
  const wrap = document.createElement('div')

  wrap.className = 'panel-auth-wrap'
  const inner = document.createElement('div')

  inner.className = 'panel-auth-inner'
  wrap.appendChild(inner)
  root.appendChild(wrap)

  mountMexericaAuthView({
    container: inner,
    serverUrl: settings.serverUrl,
    showWordmark: true,
    subtitle: t('subtitle'),
    initialError,
    onAuthenticated: async () => {
      await init()
    },
  })
}

function renderMainShell(): void {
  root.replaceChildren()
  const shell = document.createElement('div')

  shell.className = 'panel-shell'
  shell.innerHTML = `
    <header class="topbar">
      <div id="topbar-brand" class="topbar-brand">
        <span id="status-dot" class="status-dot" title="${t('disconnected')}"></span>
      </div>
      <div class="topbar-actions">
        <button id="btn-new" type="button" class="icon-btn" title="${t('newChat')}" aria-label="${t('newChat')}">${ICONS.plus}</button>
        <button id="btn-prefs" type="button" class="icon-btn" title="${t('prefsToggle')}" aria-label="${t('prefsToggle')}">${ICONS.sliders}</button>
        <button id="btn-opts" type="button" class="icon-btn" title="${t('openSettings')}" aria-label="${t('openSettings')}">${ICONS.settings}</button>
        <button id="btn-logout" type="button" class="icon-btn" title="${t('signOut')}" aria-label="${t('signOut')}">${ICONS.logOut}</button>
      </div>
    </header>

    <div class="context-bar">
      <select id="sel-team" class="ctx-select ctx-select--team" aria-label="${t('workspace')}"></select>
      <div class="conv-picker-wrap">
        <button id="btn-conv-picker" type="button" class="conv-picker-trigger" aria-haspopup="listbox" aria-expanded="false" aria-label="${t('conversation')}"></button>
        <div id="conv-popover" class="conv-popover" role="listbox" hidden></div>
      </div>
    </div>

    <div id="prefs-drawer" class="prefs-drawer" hidden>
      <div class="prefs-field">
        <label for="sel-runtime">${t('runtimeLabel')}</label>
        <select id="sel-runtime" class="ctx-select" aria-label="${t('runtimeLabel')}"></select>
      </div>
      <div class="prefs-field">
        <label for="sel-model">${t('modelLabel')}</label>
        <select id="sel-model" class="ctx-select" aria-label="${t('modelLabel')}"></select>
      </div>
      <div class="prefs-field">
        <label for="sel-driver">${t('driverModeLabel')}</label>
        <select id="sel-driver" class="ctx-select" aria-label="${t('driverModeLabel')}">
          <option value="ask">${t('driverAsk')}</option>
          <option value="auto">${t('driverAuto')}</option>
          <option value="read-only">${t('driverReadOnly')}</option>
        </select>
      </div>
      <div class="prefs-field">
        <label for="sel-bg">${t('bgModeLabel')}</label>
        <select id="sel-bg" class="ctx-select" aria-label="${t('bgModeLabel')}">
          <option value="tab-group">${t('bgGroup')}</option>
          <option value="dedicated-window">${t('bgWindow')}</option>
        </select>
      </div>
    </div>

    <div id="bg-tabs-bar" class="bg-tabs-bar" hidden></div>
    <div id="working-banner" class="working-banner" hidden>
      <span id="working-text"></span>
      <button id="btn-stop-work" type="button" class="btn-stop-sm">${t('stop')}</button>
    </div>
    <div id="error-banner" class="error-banner" role="alert" hidden></div>

    <div id="mentions-slot" class="access-slot" hidden></div>
    <div id="access-slot" class="access-slot" hidden></div>
    <section id="chat-list" class="chat-list"></section>

    <div id="drop-overlay" class="drop-overlay" hidden>
      <div class="drop-overlay-card">
        <span class="mx-icon">${ICONS.paperclip}</span>
        <strong>${t('dropFilesHint', { n: MAX_ATTACHMENTS })}</strong>
        <span>${t('dropFilesSub')}</span>
      </div>
    </div>

    <footer class="composer-wrap">
      <div class="composer-card">
        <div id="composer-tray" class="composer-tray"></div>
        <div id="voice-bar" class="voice-bar" hidden></div>
        <textarea id="composer-input" class="composer-input" rows="2" placeholder="${t('composerPlaceholder')}"></textarea>
        <div class="composer-footer">
          <div class="composer-tools">
            <button id="btn-page" type="button" class="chip-btn">${ICONS.globe}<span>${t('usePage')}</span></button>
            <button id="btn-annotate" type="button" class="chip-btn">${ICONS.crosshair}<span id="lbl-annotate">${t('annotate')}</span></button>
            <button id="btn-file" type="button" class="chip-btn icon-only" title="${t('attachFile')}" aria-label="${t('attachFile')}">${ICONS.paperclip}</button>
            <button id="btn-voice" type="button" class="chip-btn icon-only" title="${t('voiceRecord')}" aria-label="${t('voiceRecord')}">${ICONS.mic}</button>
            <input id="file-input" type="file" hidden multiple />
          </div>
          <button id="btn-send" type="button" class="send-circle-btn" title="${t('send')}" aria-label="${t('send')}">${ICONS.sendArrow}</button>
        </div>
      </div>
    </footer>
  `
  root.appendChild(shell)
  const brandEl = shell.querySelector('#topbar-brand') as HTMLElement

  brandEl.prepend(createBrandWordmark(20))

  populateSelectors()
  bindShellEvents()
  renderAccessCard()
  void renderMentionsNotice()
  refreshChatArea()
  renderComposerTray()
  renderTabsBar()
  updateStatusIndicator()
  updateWorkingBanner()
  updateErrorBanner()
  updateSendButton()
}

function renderAccessCard(): void {
  const slot = document.getElementById('access-slot')

  if (!slot) return
  // One card at a time: both would push the message box out of a short panel.
  const unanswered = settings.browserAccess === undefined && !mentionsNotice

  slot.hidden = !unanswered
  slot.replaceChildren(...(unanswered ? [createAccessCard()] : []))
}

async function renderMentionsNotice(): Promise<void> {
  mentionsNotice ||= await mentionsNoticeDue(settings.xMentionsEnabled)
  const slot = document.getElementById('mentions-slot')

  if (!slot || !mentionsNotice) return
  renderAccessCard()
  slot.hidden = false
  slot.replaceChildren(
    createMentionsNotice(settings.xMentionsEnabled, () => {
      mentionsNotice = false
      slot.hidden = true
      renderAccessCard()
    }),
  )
}

function populateSelectors(): void {
  const teamSel = document.getElementById('sel-team') as HTMLSelectElement | null
  const drvSel = document.getElementById('sel-driver') as HTMLSelectElement | null
  const bgSel = document.getElementById('sel-bg') as HTMLSelectElement | null

  if (teamSel) {
    teamSel.replaceChildren()
    for (const tm of teams) {
      const opt = document.createElement('option')

      opt.value = tm.id
      opt.textContent = tm.name
      opt.selected = tm.id === activeTeamId
      teamSel.appendChild(opt)
    }
  }
  renderConversationPicker()
  if (drvSel) drvSel.value = settings.driverMode
  if (bgSel) bgSel.value = settings.backgroundMode
  populateRuntimeAndModelSelectors()
}

function setConvPopoverOpen(open: boolean): void {
  convPopoverOpen = open
  const popover = document.getElementById('conv-popover')
  const trigger = document.getElementById('btn-conv-picker')

  if (popover) popover.hidden = !open
  if (trigger) trigger.setAttribute('aria-expanded', open ? 'true' : 'false')
}

async function selectConversationTarget(target: string): Promise<boolean> {
  setConvPopoverOpen(false)
  cancelActiveVoice()
  if (target === '__new__') {
    startFreshConversationState()
    await saveSettings({ lastSessionId: undefined })
    await refreshModelOptions()
  } else if (client && activeTeamId) {
    const applied = await openExistingConversation(target, activeTeamId)

    if (!applied) return false
    await saveSettings({ lastSessionId: activeSessionId })
  }
  populateSelectors()
  refreshChatArea()
  postBg({
    type: 'panel-prefs',
    driverMode: settings.driverMode,
    backgroundMode: settings.backgroundMode,
    sessionKey: currentSessionKey(),
    sessionTitle: currentConversationTitle(),
  })
  renderTabsBar()
  await bridge.syncMeta({ sessionId: activeSessionId, ...pageMetaForAgent(null) })

  return true
}

function renderConversationPicker(): void {
  const trigger = document.getElementById('btn-conv-picker')
  const popover = document.getElementById('conv-popover')

  if (!trigger || !popover) return

  const active = activeEntityInfo()
  const activeConv = conversations.find((c) => c.sessionId === activeSessionId)
  const triggerLabel = active?.name ?? activeConv?.title ?? t('newChat')

  trigger.replaceChildren()
  if (active) {
    trigger.appendChild(
      createBotAvatarElement({
        sessionId: active.sessionId,
        avatar: active.avatar,
        avatarBackground: active.avatarBackground,
        berga: active.berga,
        size: 20,
      }),
    )
  } else {
    const ic = document.createElement('span')

    ic.className = 'mx-icon conv-picker-fallback-icon'
    ic.innerHTML = ICONS.plus
    trigger.appendChild(ic)
  }
  const labelSpan = document.createElement('span')

  labelSpan.className = 'conv-picker-label'
  labelSpan.textContent = triggerLabel
  const chev = document.createElement('span')

  chev.className = 'mx-icon conv-picker-chev'
  chev.innerHTML = ICONS.chevronDown
  trigger.append(labelSpan, chev)

  popover.replaceChildren()

  if (bergaSessionId || bergaNeedsComputer) {
    const bergaBtn = document.createElement('button')

    bergaBtn.type = 'button'
    bergaBtn.className = `conv-opt conv-opt--berga${bergaSessionId && activeSessionId === bergaSessionId ? ' selected' : ''}`
    bergaBtn.disabled = !bergaSessionId
    bergaBtn.appendChild(
      createBotAvatarElement({
        sessionId: bergaSessionId || 'berga',
        berga: true,
        size: 30,
      }),
    )
    const meta = document.createElement('span')

    meta.className = 'conv-opt-meta'
    const nm = document.createElement('span')

    nm.className = 'conv-opt-name'
    nm.textContent = t('bergaName')
    const sub = document.createElement('span')

    sub.className = 'conv-opt-sub'
    sub.textContent = bergaSessionId ? t('bergaDesc') : t('bergaNeedsComputer')
    meta.append(nm, sub)
    bergaBtn.appendChild(meta)
    if (bergaSessionId && activeSessionId === bergaSessionId) {
      const ck = document.createElement('span')

      ck.className = 'mx-icon conv-opt-check'
      ck.innerHTML = ICONS.check
      bergaBtn.appendChild(ck)
    }
    if (bergaSessionId) {
      bergaBtn.addEventListener('click', () => void selectConversationTarget(bergaSessionId))
    }
    popover.appendChild(bergaBtn)
  }

  if (bots.length > 0) {
    const hdr = document.createElement('div')

    hdr.className = 'conv-group-label'
    hdr.textContent = t('botsGroup')
    popover.appendChild(hdr)

    for (const bot of bots) {
      const btn = document.createElement('button')
      const selected = bot.sessionId === activeSessionId

      btn.type = 'button'
      btn.className = `conv-opt${selected ? ' selected' : ''}`
      btn.appendChild(
        createBotAvatarElement({
          sessionId: bot.sessionId,
          avatar: bot.avatar,
          avatarBackground: bot.avatarBackground,
          size: 24,
        }),
      )
      const nm = document.createElement('span')

      nm.className = 'conv-opt-name'
      nm.textContent = bot.title || bot.sessionId.slice(0, 8)
      btn.appendChild(nm)
      if (selected) {
        const ck = document.createElement('span')

        ck.className = 'mx-icon conv-opt-check'
        ck.innerHTML = ICONS.check
        btn.appendChild(ck)
      }
      btn.addEventListener('click', () => void selectConversationTarget(bot.sessionId))
      popover.appendChild(btn)
    }
  }

  if (conversations.length > 0) {
    const hdr = document.createElement('div')

    hdr.className = 'conv-group-label'
    hdr.textContent = t('recentChatsGroup')
    popover.appendChild(hdr)

    for (const conv of conversations.slice(0, 15)) {
      const btn = document.createElement('button')
      const selected = conv.sessionId === activeSessionId

      btn.type = 'button'
      btn.className = `conv-opt${selected ? ' selected' : ''}`
      const nm = document.createElement('span')

      nm.className = 'conv-opt-name'
      nm.textContent = conv.title || conv.sessionId.slice(0, 8)
      btn.appendChild(nm)
      if (selected) {
        const ck = document.createElement('span')

        ck.className = 'mx-icon conv-opt-check'
        ck.innerHTML = ICONS.check
        btn.appendChild(ck)
      }
      btn.addEventListener('click', () => void selectConversationTarget(conv.sessionId))
      popover.appendChild(btn)
    }
  }

  const divider = document.createElement('div')

  divider.className = 'conv-popover-divider'
  const newBtn = document.createElement('button')

  newBtn.type = 'button'
  newBtn.className = 'conv-opt conv-opt--new'
  const plusIc = document.createElement('span')

  plusIc.className = 'mx-icon'
  plusIc.innerHTML = ICONS.plus
  const newTxt = document.createElement('span')

  newTxt.className = 'conv-opt-name'
  newTxt.textContent = t('newChat')
  newBtn.append(plusIc, newTxt)
  newBtn.addEventListener('click', () => void selectConversationTarget('__new__'))
  popover.append(divider, newBtn)
}

function populateRuntimeAndModelSelectors(): void {
  const rtSel = document.getElementById('sel-runtime') as HTMLSelectElement | null
  const modelSel = document.getElementById('sel-model') as HTMLSelectElement | null

  if (rtSel) {
    rtSel.replaceChildren()
    const autoOpt = document.createElement('option')

    autoOpt.value = ''
    autoOpt.textContent = t('runtimeAuto')
    rtSel.appendChild(autoOpt)

    const effectiveRuntimeId = isExistingConversation
      ? conversationLockedRuntimeId
      : activeRuntimeId

    for (const rt of runtimes) {
      const opt = document.createElement('option')

      opt.value = rt.id
      const display = rt.label || rt.name || rt.provider || rt.id.slice(0, 8)

      opt.textContent = rt.online === false ? `${display} (offline)` : display
      opt.selected = rt.id === effectiveRuntimeId
      rtSel.appendChild(opt)
    }
    if (!effectiveRuntimeId) autoOpt.selected = true
    rtSel.disabled = isExistingConversation
  }

  if (modelSel) {
    modelSel.replaceChildren()
    const modelOpt = modelConfigOptions.find((o) => o.kind === 'model')
    const defaultOpt = document.createElement('option')

    defaultOpt.value = ''
    defaultOpt.textContent = t('modelAuto')
    modelSel.appendChild(defaultOpt)

    if (modelOpt?.options?.length) {
      for (const choice of modelOpt.options) {
        const opt = document.createElement('option')

        opt.value = choice.value
        opt.textContent = choice.name || choice.value
        opt.selected = choice.value === selectedModelValue
        opt.disabled = !modelAllowed(choice.value)
        modelSel.appendChild(opt)
      }
      modelSel.disabled = false
    } else {
      defaultOpt.selected = true
      modelSel.disabled = true
    }
  }
}

function detachActiveRunUiOnly(): void {
  if (!activeRun) return
  activeRun.abort.abort()
  activeRun = null
  updateSendButton()
}

function bindShellEvents(): void {
  const teamSel = document.getElementById('sel-team') as HTMLSelectElement
  const convTrigger = document.getElementById('btn-conv-picker') as HTMLButtonElement
  const rtSel = document.getElementById('sel-runtime') as HTMLSelectElement
  const modelSel = document.getElementById('sel-model') as HTMLSelectElement
  const drvSel = document.getElementById('sel-driver') as HTMLSelectElement
  const bgSel = document.getElementById('sel-bg') as HTMLSelectElement
  const input = document.getElementById('composer-input') as HTMLTextAreaElement
  const sendBtn = document.getElementById('btn-send') as HTMLButtonElement
  const fileInput = document.getElementById('file-input') as HTMLInputElement

  document.getElementById('btn-new')?.addEventListener('click', async () => {
    startFreshConversationState()
    await saveSettings({ lastSessionId: undefined })
    await refreshModelOptions()
    populateSelectors()
    refreshChatArea()
    postBg({
      type: 'panel-prefs',
      driverMode: settings.driverMode,
      backgroundMode: settings.backgroundMode,
      sessionKey: currentSessionKey(),
      sessionTitle: currentConversationTitle(),
    })
    renderTabsBar()
    void bridge.syncMeta({ sessionId: activeSessionId, ...pageMetaForAgent(null) })
  })

  document.getElementById('btn-prefs')?.addEventListener('click', () => {
    const drawer = document.getElementById('prefs-drawer')
    const btn = document.getElementById('btn-prefs')

    if (!drawer) return
    drawer.hidden = !drawer.hidden
    btn?.classList.toggle('active', !drawer.hidden)
  })

  document.getElementById('btn-opts')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage()
  })

  document.getElementById('btn-logout')?.addEventListener('click', async () => {
    leaveSession()
    await saveAuth(null)
    renderAuthScreen()
  })

  document.getElementById('btn-stop-work')?.addEventListener('click', () => {
    stopSessionWork()
    if (activeRun && client) {
      void client.abortChat(activeRun.streamId)
      activeRun.abort.abort()
    }
  })

  teamSel.addEventListener('change', async () => {
    cancelActiveVoice()
    activeTeamId = teamSel.value
    await saveSettings({ lastTeamId: activeTeamId, lastSessionId: undefined })
    await loadWorkspaceData(activeTeamId)
    populateSelectors()
    refreshChatArea()
    await connectBridgeAndBg()
  })

  convTrigger.addEventListener('click', (ev) => {
    ev.stopPropagation()
    setConvPopoverOpen(!convPopoverOpen)
  })
  document.addEventListener('click', (ev) => {
    if (!convPopoverOpen) return
    const target = ev.target as Node | null
    const wrap = convTrigger.closest('.conv-picker-wrap')

    if (wrap && target && wrap.contains(target)) return
    setConvPopoverOpen(false)
  })
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && convPopoverOpen) setConvPopoverOpen(false)
  })

  rtSel.addEventListener('change', async () => {
    if (isExistingConversation) return
    activeRuntimeId = rtSel.value
    selectedModelValue = ''
    await saveSettings({ lastRuntimeId: activeRuntimeId || undefined })
    await refreshModelOptions()
  })

  modelSel.addEventListener('change', async () => {
    selectedModelValue = modelSel.value
    const wasRefused = Boolean(modelRefusal) && errorBanner === modelRefusal

    if (wasRefused) {
      errorBanner = ''
      updateErrorBanner()
    }
    if (isExistingConversation && client && activeTeamId && selectedModelValue) {
      const modelOpt = modelConfigOptions.find((o) => o.kind === 'model')

      if (modelOpt) {
        try {
          const updated = await client.patchConversationModelConfig(
            activeSessionId,
            activeTeamId,
            modelOpt.id,
            selectedModelValue,
          )

          modelConfigOptions = updated.options ?? modelConfigOptions
          populateRuntimeAndModelSelectors()
        } catch (err) {
          errorBanner = err instanceof Error ? err.message : String(err)
          updateErrorBanner()

          return
        }
      }
    }
    // A mention on X that the last model could not answer goes out on this one.
    if (wasRefused) void consumePendingXMention()
  })

  drvSel.addEventListener('change', async () => {
    settings = await saveSettings({ driverMode: drvSel.value as DriverMode })
    postBg({
      type: 'panel-prefs',
      driverMode: settings.driverMode,
      backgroundMode: settings.backgroundMode,
    })
    await bridge.syncMeta({ driverMode: settings.driverMode })
  })

  bgSel.addEventListener('change', async () => {
    settings = await saveSettings({ backgroundMode: bgSel.value as BackgroundMode })
    postBg({
      type: 'panel-prefs',
      driverMode: settings.driverMode,
      backgroundMode: settings.backgroundMode,
    })
    await bridge.syncMeta({ backgroundMode: settings.backgroundMode })
  })

  document.getElementById('btn-page')?.addEventListener('click', () => void attachCurrentPage())
  document.getElementById('btn-annotate')?.addEventListener('click', () => void startAnnotation())
  document.getElementById('btn-file')?.addEventListener('click', () => fileInput.click())
  document.getElementById('btn-voice')?.addEventListener('click', () => void toggleVoice())

  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files ?? [])

    fileInput.value = ''
    await addPendingFiles(files)
  })

  input.addEventListener('paste', async (ev) => {
    const items = Array.from(ev.clipboardData?.items ?? [])
    const pasted: File[] = []
    const fromPage = takenFromPage(ev.clipboardData)

    for (const item of items) {
      if (item.kind === 'file') {
        const file = item.getAsFile()

        if (file) {
          const named =
            file.name ||
            `paste-${Date.now()}.${(file.type.split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '')}`

          pasted.push(file.name ? file : new File([file], named, { type: file.type }))
        }
      }
    }
    if (pasted.length > 0) await addPendingFiles(pasted, fromPage)
  })

  const shellEl = root.querySelector('.panel-shell') as HTMLElement | null
  const dropOverlay = document.getElementById('drop-overlay')

  if (shellEl && dropOverlay) {
    const hasFiles = (ev: DragEvent) => Array.from(ev.dataTransfer?.types ?? []).includes('Files')

    shellEl.addEventListener('dragenter', (ev) => {
      if (!hasFiles(ev)) return
      ev.preventDefault()
      dragDepth += 1
      dropOverlay.hidden = false
    })
    shellEl.addEventListener('dragover', (ev) => {
      if (!hasFiles(ev)) return
      ev.preventDefault()
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy'
      dropOverlay.hidden = false
    })
    shellEl.addEventListener('dragleave', (ev) => {
      if (!hasFiles(ev)) return
      dragDepth = Math.max(0, dragDepth - 1)
      if (dragDepth === 0) dropOverlay.hidden = true
    })
    shellEl.addEventListener('drop', (ev) => {
      if (!hasFiles(ev)) return
      ev.preventDefault()
      dragDepth = 0
      dropOverlay.hidden = true
      const dropped = Array.from(ev.dataTransfer?.files ?? [])

      if (dropped.length > 0) void addPendingFiles(dropped, takenFromPage(ev.dataTransfer))
    })
  }

  input.addEventListener('keydown', (ev) => {
    const action = composerKeyAction(
      ev,
      readComposerSendKeyMode(settings.composerSendKeyMode),
      navigator.userAgent.includes('Macintosh'),
      activeRun !== null,
    )

    if (action === 'native') return
    ev.preventDefault()
    if (action === 'send') void handleSendOrStop()
  })
  sendBtn.addEventListener('click', (ev) => {
    // The second click of a double click neither stops what the first one sent nor sends what it
    // gave back. A later click on Stop counts, also when Chrome takes both for a double click.
    if (ev.detail > 1 && (!activeRun || performance.now() - stopShownAt < 400)) return
    void handleSendOrStop()
  })
}

/** Every new chat shares one key: one that was never sent cannot be opened again. */
function unsentKey(): string {
  return `${activeTeamId}:${isExistingConversation ? activeSessionId : 'new'}`
}

/** Puts back what the open chat could not send, ahead of anything written since. */
function returnUnsentMessages(): void {
  const input = document.getElementById('composer-input') as HTMLTextAreaElement | null
  const key = unsentKey()
  const returned = unsentMessages.filter((m) => m.key === key)

  if (input && returned.length > 0) {
    const joined = joinAttachmentBlocks([...returned, { text: input.value, files: attachedFiles }])

    unsentMessages = unsentMessages.filter((m) => m.key !== key)
    input.value = joined.text
    attachedPage ??= returned.find((m) => m.page)?.page ?? null
    attachedFiles = joined.files
    renderComposerTray()
  }
  updateErrorBanner()
}

/** Says where a message that was not sent waits, for as long as another chat is open. */
function unsentNotice(): string {
  const waiting = unsentMessages.filter((m) => m.key !== unsentKey()).at(-1)

  if (!waiting) return ''
  const otherTeam = teams.find((tm) => tm.id === waiting.team && tm.id !== activeTeamId)
  const name = [waiting.chat || t('newChat'), otherTeam?.name].filter(Boolean).join(' · ')

  return t('unsentElsewhere', { name })
}

function overFileLimit(): boolean {
  return attachedFiles.length > MAX_ATTACHMENTS
}

function syncAttachmentTags(): void {
  attachedFiles = assignAttachmentTags(attachedFiles)
}

async function addPendingFiles(files: File[], fromPage = false): Promise<void> {
  const startClient = client
  const remaining = Math.max(0, MAX_ATTACHMENTS - attachedFiles.length)

  if (remaining === 0) {
    errorBanner = t('maxFilesReached', { n: MAX_ATTACHMENTS })
    updateErrorBanner()

    return
  }
  if (files.length > remaining) {
    errorBanner = t('maxFilesReached', { n: MAX_ATTACHMENTS })
    updateErrorBanner()
  }
  for (const file of files.slice(0, remaining)) {
    const mimeType = file.type || 'application/octet-stream'
    const previewUrl = mimeType.startsWith('image/')
      ? await readFileAsDataUrl(file).catch(() => undefined)
      : undefined

    if (client !== startClient) return
    attachedFiles.push({
      name: file.name || `arquivo-${Date.now()}`,
      mimeType,
      mediaType: mimeType,
      blob: file,
      size: file.size,
      previewUrl,
      ...(fromPage ? { fromChrome: true as const } : {}),
    })
  }
  syncAttachmentTags()
  renderComposerTray()
}

function insertTextAtCursor(text: string): void {
  const input = document.getElementById('composer-input') as HTMLTextAreaElement | null

  if (!input) return
  const start = input.selectionStart ?? input.value.length
  const end = input.selectionEnd ?? input.value.length
  const before = input.value.slice(0, start)
  const after = input.value.slice(end)
  const needsSpaceBefore = before.length > 0 && !/\s$/.test(before)
  const inserted = `${needsSpaceBefore ? ' ' : ''}${text} `

  input.value = `${before}${inserted}${after}`
  const nextPos = before.length + inserted.length

  input.focus()
  input.setSelectionRange(nextPos, nextPos)
}

async function attachCurrentPage(): Promise<void> {
  const startClient = client
  const tab = await resolveCurrentTab()

  if (!tab?.id || !isWebUrl(tab.url)) {
    errorBanner = 'Abra um site http(s) nesta aba para anexar a página.'
    updateErrorBanner()

    return
  }
  try {
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readCurrentPageInTab,
      world: 'ISOLATED',
    })
    const cleaned = cleanPageRead(res[0]?.result)

    if (cleaned && client === startClient) {
      attachedPage = cleaned
      errorBanner = ''
      renderComposerTray()
      updateErrorBanner()
    }
  } catch (err) {
    errorBanner = err instanceof Error ? err.message : String(err)
    updateErrorBanner()
  }
}

async function startAnnotation(): Promise<void> {
  const startClient = client
  const tab = await resolveCurrentTab()

  if (client !== startClient) return
  if (!tab?.id || !isWebUrl(tab.url)) {
    errorBanner = 'Abra um site http(s) nesta aba para anotar elementos.'
    updateErrorBanner()

    return
  }
  annotating = true
  annotatedTabId = tab.id
  frameworkByPin.clear()
  renderComposerTray()
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: installMexericaAnnotator,
      args: [
        {
          hint: t('annotateBarHint'),
          capture: t('annotateCapture'),
          cancel: t('annotateCancel'),
          notePlaceholder: t('annotateNotePlaceholder'),
          logoSvg: MEXERICA_SYMBOL_SVG,
        },
      ],
      world: 'ISOLATED',
    })
    if (client !== startClient) await destroyAnnotatorInTab(tab.id)
  } catch (err) {
    annotating = false
    errorBanner = err instanceof Error ? err.message : String(err)
    renderComposerTray()
    updateErrorBanner()
  }
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60

  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function stopVoiceUiLoop(): void {
  if (voiceFrameId !== null) {
    cancelAnimationFrame(voiceFrameId)
    voiceFrameId = null
  }
  const bar = document.getElementById('voice-bar')

  if (bar) {
    bar.hidden = true
    bar.replaceChildren()
  }
  const btn = document.getElementById('btn-voice') as HTMLButtonElement | null

  if (btn) {
    btn.classList.remove('recording')
    btn.innerHTML = ICONS.mic
    btn.title = t('voiceRecord')
  }
}

function renderVoiceBar(): void {
  const bar = document.getElementById('voice-bar')

  if (!bar) return
  if (!recorder) {
    bar.hidden = true
    bar.replaceChildren()

    return
  }
  bar.hidden = false
  bar.replaceChildren()

  const dot = document.createElement('span')

  dot.id = 'voice-dot'
  dot.className = `voice-dot${recorder.isPaused() ? ' paused' : ''}`

  const timer = document.createElement('span')

  timer.id = 'voice-timer'
  timer.className = 'voice-timer'
  timer.textContent = formatDuration(recorder.elapsedMs())

  const wave = document.createElement('div')

  wave.id = 'voice-wave'
  wave.className = 'voice-wave'
  for (let i = 0; i < 20; i++) {
    const b = document.createElement('span')

    b.className = 'voice-wave-bar'
    b.style.height = `${Math.round(4 + (voiceWaveSamples[i] ?? 0) * 16)}px`
    wave.appendChild(b)
  }

  const pauseBtn = document.createElement('button')

  pauseBtn.id = 'voice-pause-btn'
  pauseBtn.type = 'button'
  pauseBtn.className = 'voice-ctrl-btn'
  pauseBtn.innerHTML = recorder.isPaused() ? ICONS.play : ICONS.pause
  pauseBtn.title = recorder.isPaused() ? t('voiceResume') : t('voicePause')
  pauseBtn.addEventListener('click', () => {
    if (!recorder) return
    if (recorder.isPaused()) recorder.resume()
    else recorder.pause()
    pauseBtn.innerHTML = recorder.isPaused() ? ICONS.play : ICONS.pause
    pauseBtn.title = recorder.isPaused() ? t('voiceResume') : t('voicePause')
    dot.classList.toggle('paused', recorder.isPaused())
  })

  const cancelBtn = document.createElement('button')

  cancelBtn.type = 'button'
  cancelBtn.className = 'voice-ctrl-btn'
  cancelBtn.innerHTML = ICONS.x
  cancelBtn.title = t('voiceCancel')
  cancelBtn.addEventListener('click', () => {
    cancelActiveVoice()
  })

  const doneBtn = document.createElement('button')

  doneBtn.type = 'button'
  doneBtn.className = 'voice-ctrl-btn voice-ctrl-btn--primary'
  doneBtn.innerHTML = ICONS.check
  doneBtn.title = t('voiceSend')
  doneBtn.addEventListener('click', () => void finishVoiceRecording())

  bar.append(dot, timer, wave, pauseBtn, cancelBtn, doneBtn)
}

function tickVoiceWaveform(): void {
  if (!recorder) return
  const now = performance.now()

  if (now - lastVoiceSampleAt >= 75) {
    lastVoiceSampleAt = now
    const level = recorder.level()

    voiceWaveSamples = [...voiceWaveSamples.slice(-19), level]
    const timer = document.getElementById('voice-timer')

    if (timer) {
      timer.textContent = recorder.isPaused()
        ? `${formatDuration(recorder.elapsedMs())} · ${t('voicePaused')}`
        : formatDuration(recorder.elapsedMs())
    }
    const wave = document.getElementById('voice-wave')

    if (wave) {
      const bars = wave.children

      for (let i = 0; i < bars.length; i++) {
        const el = bars[i] as HTMLElement
        const sample = voiceWaveSamples[i] ?? 0

        el.style.height = `${Math.round(4 + sample * 16)}px`
      }
    }
  }
  voiceFrameId = requestAnimationFrame(tickVoiceWaveform)
}

function cancelActiveVoice(): void {
  voiceContextGen += 1
  const active = recorder

  recorder = null
  voiceState = 'idle'
  active?.cancel()
  stopVoiceUiLoop()
  const btn = document.getElementById('btn-voice') as HTMLButtonElement | null

  if (btn) {
    btn.disabled = false
    btn.classList.remove('recording')
    btn.innerHTML = ICONS.mic
  }
}

async function transcribeTake(take: VoiceTake, ctxGen: number): Promise<void> {
  const btn = document.getElementById('btn-voice') as HTMLButtonElement | null
  const startTeam = activeTeamId
  const startSession = activeSessionId

  voiceState = 'transcribing'
  if (btn) btn.disabled = true
  try {
    if (client && startTeam) {
      const text = await client.transcribeAudio(startTeam, take.blob)

      if (
        text &&
        ctxGen === voiceContextGen &&
        activeTeamId === startTeam &&
        activeSessionId === startSession
      ) {
        insertTextAtCursor(text)
      }
    }
  } catch (err) {
    if (ctxGen === voiceContextGen) {
      errorBanner = err instanceof Error ? err.message : String(err)
      updateErrorBanner()
    }
  } finally {
    if (ctxGen === voiceContextGen) {
      voiceState = 'idle'
      if (btn) {
        btn.disabled = false
        btn.innerHTML = ICONS.mic
      }
    }
  }
}

async function finishVoiceRecording(): Promise<void> {
  const active = recorder

  if (!active || voiceState !== 'recording') return
  const ctxGen = voiceContextGen

  recorder = null
  stopVoiceUiLoop()
  const take = await active.stop()

  if (ctxGen !== voiceContextGen) return
  await transcribeTake(take, ctxGen)
}

async function toggleVoice(): Promise<void> {
  if (voiceState === 'starting' || voiceState === 'transcribing') return
  if (recorder && voiceState === 'recording') {
    await finishVoiceRecording()

    return
  }

  const ctxGen = ++voiceContextGen

  voiceState = 'starting'
  try {
    voiceWaveSamples = Array(20).fill(0)
    lastVoiceSampleAt = 0
    const nextRecorder = await startVoiceRecording({
      onAutoStop: (take) => {
        if (ctxGen !== voiceContextGen) return
        recorder = null
        stopVoiceUiLoop()
        void transcribeTake(take, ctxGen)
      },
    })

    if (ctxGen !== voiceContextGen) {
      nextRecorder.cancel()

      return
    }
    recorder = nextRecorder
    voiceState = 'recording'
    const btn = document.getElementById('btn-voice') as HTMLButtonElement | null

    if (btn) {
      btn.classList.add('recording')
      btn.innerHTML = ICONS.stopSquare
      btn.title = t('voiceStop')
    }
    renderVoiceBar()
    voiceFrameId = requestAnimationFrame(tickVoiceWaveform)
  } catch (err) {
    if (ctxGen === voiceContextGen) {
      voiceState = 'idle'
      errorBanner = err instanceof Error ? err.message : String(err)
      updateErrorBanner()
    }
  }
}

/** The @mexericabot answer on X, when the server offers it; a failure here never touches the save. */
async function askXBotAck(api: MexericaClient, ack: XBotAckRequest): Promise<void> {
  try {
    if (await api.xBotAcksAvailable()) await api.requestXBotAck(ack)
  } catch {
    // Older server, answer off, or X unreachable: the save already went through.
  }
}

async function consumePendingXMention(expectedId?: string): Promise<void> {
  if (!client || !activeTeamId || activeRun || claimingXMention) return
  claimingXMention = true
  const startClient = client
  const startTeamId = activeTeamId
  const account = auth && accountKey(auth)
  /** It then stays saved for the next trigger. */
  const moved = () => client !== startClient || activeTeamId !== startTeamId

  try {
    const queue = await readPendingXMentions()
    const pending = queue.find((item) => {
      if (item.account !== account) return false
      if (expectedId && item.id !== expectedId) return false
      if (boundTabId !== null && item.tabId !== undefined && item.tabId !== boundTabId) {
        return false
      }

      return true
    })

    if (!pending || moved()) return

    const configuredBotId =
      settings.xMentionsBotByTeam?.[activeTeamId] ?? settings.xMentionsBotSessionId
    const allKnownIds = new Set([
      ...(bergaSessionId ? [bergaSessionId] : []),
      ...bots.map((b) => b.sessionId),
      ...conversations.map((c) => c.sessionId),
    ])

    if (configuredBotId && configuredBotId !== activeSessionId) {
      let resolvedTarget = allKnownIds.has(configuredBotId)

      if (!resolvedTarget) {
        const probe = await client
          .getConversation(configuredBotId, activeTeamId, { omitMessages: true })
          .catch(() => null)

        if (moved()) return
        resolvedTarget = Boolean(probe)
      }
      if (!resolvedTarget) {
        errorBanner = t('xMentionsBotUnavailable')
        updateErrorBanner()

        return
      }
      const switched = await selectConversationTarget(configuredBotId)

      if (!switched || moved() || activeSessionId !== configuredBotId) return
    }

    const prompt = formatXThreadPrompt(pending.payload, t('xMentionDefaultAsk'))
    const ack = xBotAckRequest(pending.payload, activeTeamId, activeSessionId, currentLocale())
    const ackClient = client
    let acked = false
    const onAccepted = async () => {
      if (acked) return
      acked = true
      if (ack) void askXBotAck(ackClient, ack)
      const remaining = await removePendingXMention(pending.id)

      if (pending.tabId !== undefined && !remaining.some((item) => item.tabId === pending.tabId)) {
        void chrome.action.setBadgeText({ text: '', tabId: pending.tabId }).catch(() => {})
      }
    }

    claimingXMention = false
    await handleSendOrStop(prompt, onAccepted)
  } finally {
    claimingXMention = false
  }
}

/** `/compact` runs here and never reaches the chat (MEP-1981). */
async function runCompact(command: 'alone' | 'mixed', input: HTMLTextAreaElement): Promise<void> {
  const sessionId = activeSessionId
  const show = (text: string, running = false) => {
    compactNotices.set(sessionId, { text, running })
    refreshChatArea()
  }

  if (!client || compactNotices.get(sessionId)?.running) return
  if (command === 'mixed') return show(t('compactAlone'))
  input.value = ''
  if (!isExistingConversation && messages.length === 0) return show(t('compactNothing'))
  show(t('compactRunning'), true)
  const verdict = await checkConversation(client, activeTeamId, sessionId)

  if (verdict !== 'allowed') {
    show('')

    return showModelRefusal(verdict)
  }
  const ask = (names: string[]) =>
    new Promise<boolean>((resolve) => {
      const question = renewalCard(names, (yes) => {
        show(yes ? t('compactRunning') : '', true)
        resolve(yes)
      })

      compactNotices.set(sessionId, { text: '', running: true, question })
      refreshChatArea()
    })

  show(await compactConversation(client, sessionId, activeTeamId, ask))
}

async function handleSendOrStop(
  overrideText?: string,
  onAccepted?: () => Promise<void>,
): Promise<void> {
  if (activeRun && !overrideText) {
    const run = activeRun

    if (client) void client.abortChat(run.streamId)
    run.abort.abort()
    stopSessionWork()

    return
  }
  if (!client || !activeTeamId || activeRun) return

  const input = document.getElementById('composer-input') as HTMLTextAreaElement
  const userText = overrideText !== undefined ? overrideText.trim() : input.value.trim()

  if (!userText && !attachedPage && attachedFiles.length === 0) return
  if (overrideText === undefined) {
    const command = compactCommand(userText, attachedFiles.length + (attachedPage ? 1 : 0))

    if (command) return runCompact(command, input)
    if (overFileLimit()) return updateErrorBanner()
  }
  if (!compactNotices.get(activeSessionId)?.running) compactNotices.delete(activeSessionId)

  const capturedPage = overrideText !== undefined ? null : attachedPage
  const capturedFiles = overrideText !== undefined ? [] : [...attachedFiles]
  const turnTeamId = activeTeamId
  const turnSessionId = activeSessionId
  const turnIsNew = !isExistingConversation
  const turnRuntimeId = turnIsNew ? activeRuntimeId || undefined : undefined
  const turnInitialConfig =
    turnIsNew && selectedModelValue ? { model: selectedModelValue } : undefined

  const runToken = crypto.randomUUID()
  const runStreamId = crypto.randomUUID()
  const runCtx: ActiveRunContext = {
    token: runToken,
    teamId: turnTeamId,
    sessionId: turnSessionId,
    streamId: runStreamId,
    abort: new AbortController(),
    state: createStreamTurnState(),
    statusNotice: capturedFiles.length > 0 ? t('uploadingAttachments') : '',
  }

  activeRun = runCtx
  errorBanner = ''
  if (overrideText === undefined) {
    input.value = ''
    attachedPage = null
    attachedFiles = []
  }
  renderComposerTray()
  updateErrorBanner()
  updateSendButton()
  refreshChatArea()

  const isCurrentRun = () =>
    activeRun?.token === runToken &&
    activeTeamId === turnTeamId &&
    activeSessionId === turnSessionId

  let committedUserMsg: ChatMessage | null = null
  const turnClient = client
  const turnKey = unsentKey()
  const turnChat = isExistingConversation ? currentConversationTitle() : ''
  let posted = false
  const giveBack = () => {
    if (client !== turnClient) return
    messages = messages.filter((m) => m.id !== committedUserMsg?.id)
    if (overrideText !== undefined) return
    unsentMessages.push({
      key: turnKey,
      chat: turnChat,
      team: turnTeamId,
      text: userText,
      page: capturedPage,
      files: capturedFiles,
    })
    returnUnsentMessages()
  }
  let acceptedNotified = false
  const notifyAccepted = async () => {
    if (acceptedNotified) return
    acceptedNotified = true
    await onAccepted?.()
  }

  try {
    let transferPart: TransferUploadPart | null = null

    if (capturedFiles.length > 0) {
      transferPart = await client.uploadFileTransfer(
        turnTeamId,
        capturedFiles,
        capturedPage?.annotations?.length ? 'Anotações de tela' : undefined,
        runCtx.abort.signal,
      )
      runCtx.statusNotice = ''
    }

    const parts: ChatMessagePart[] = []
    const textBlocks: string[] = []

    if (capturedPage) textBlocks.push(formatPageContextForPrompt(capturedPage))
    if (capturedFiles.length > 0) {
      const legend = formatAttachmentTagLegend(
        capturedFiles.map((f, idx) => ({
          tag: f.tag ?? `@arq${idx + 1}`,
          name: f.name,
          size: f.size,
        })),
      )

      if (legend) textBlocks.push(legend)
    }
    if (userText) textBlocks.push(userText)
    if (!capturedPage) textBlocks.push(...chromeFilesNote(capturedFiles))
    if (textBlocks.length > 0) parts.push({ type: 'text', text: textBlocks.join('\n\n') })
    if (transferPart) parts.push(transferPart)

    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: 'user', parts }

    committedUserMsg = userMsg
    messages = [...messages, userMsg]
    refreshChatArea()

    const tab = await resolveCurrentTab()

    runCtx.abort.signal.throwIfAborted()
    await bridge.syncMeta({
      sessionId: turnSessionId,
      ...pageMetaForAgent(tab),
    })

    const { verdict, runtimeId }: Awaited<ReturnType<typeof checkNewChat>> = turnIsNew
      ? await checkNewChat(client, turnTeamId, {
          runtimeId: turnRuntimeId,
          model: turnInitialConfig?.model,
        })
      : { verdict: await checkConversation(client, turnTeamId, turnSessionId, true) }

    if (!isCurrentRun()) runCtx.abort.abort()
    runCtx.abort.signal.throwIfAborted()
    if (verdict !== 'allowed') {
      giveBack()
      showModelRefusal(verdict)

      return
    }
    posted = true
    const wireTail = [toChatWireMessage(userMsg)]
    let sendResult: { status: 'streamed' } | { status: 'queued'; streamId: string }

    try {
      sendResult = await client.sendChatTurn({
        sessionId: turnSessionId,
        teamId: turnTeamId,
        streamId: runStreamId,
        messages: wireTail,
        runtimeId: runtimeId ?? turnRuntimeId,
        initialSessionConfig: turnInitialConfig,
        internalAtlasUrl: tab?.url && isWebUrl(tab.url) ? tab.url : undefined,
        signal: runCtx.abort.signal,
        onFrame: (frame) => {
          if (!isCurrentRun()) return
          void notifyAccepted()
          runCtx.state = applyChatSseFrame(runCtx.state, frame, t('serverApprovalTitle'))
          if (runCtx.state.errorText) {
            errorBanner = runCtx.state.errorText
            updateErrorBanner()
          }
          refreshChatArea()
        },
      })
      await notifyAccepted()
    } catch (streamErr) {
      const isHttpRejection = streamErr instanceof MexericaApiError && streamErr.status < 500

      if (runCtx.abort.signal.aborted || isHttpRejection || runCtx.state.receivedFrames === 0) {
        throw streamErr
      }
      // Mid-stream network interruption after frames were already received: resume same stream.
      await notifyAccepted()
      await recoverInterruptedStream(runCtx)
      sendResult = { status: 'streamed' }
    }

    if (!isCurrentRun()) return

    if (sendResult.status === 'queued') {
      await followQueuedTurn(runCtx, sendResult.streamId, userMsg.id)
    } else if (
      runCtx.state.terminal === 'none' &&
      !runCtx.abort.signal.aborted &&
      !runCtx.state.errorText
    ) {
      await recoverInterruptedStream(runCtx)
    }

    await followHandedOver(runCtx)
    if (!isCurrentRun()) return
    await finalizeCompletedRun(runCtx)
  } catch (err) {
    // Once posted, a stopped message may be on the server: only a failed POST gives it back, below.
    if (!posted) giveBack()
    if (!isCurrentRun()) return
    if (!runCtx.abort.signal.aborted) {
      const msg = err instanceof Error ? err.message : String(err)

      if (runCtx.state.receivedFrames > 0) await reconcileConversation(turnTeamId, turnSessionId)
      else if (posted) giveBack()
      errorBanner = msg
      updateErrorBanner()
    }
  } finally {
    if (activeRun?.token === runToken) {
      activeRun = null
      updateSendButton()
      refreshChatArea()
      // A mention that was not accepted stays saved for the next trigger, never an immediate resend.
      if (!onAccepted || acceptedNotified) void consumePendingXMention()
    }
  }
}

async function followQueuedTurn(
  runCtx: ActiveRunContext,
  expectedStreamId: string,
  userMessageId: string,
): Promise<void> {
  if (!client) return
  runCtx.streamId = expectedStreamId
  runCtx.statusNotice = t('queuedStatus')
  refreshChatArea()

  const deadline = Date.now() + 90_000

  while (
    activeRun?.token === runCtx.token &&
    !runCtx.abort.signal.aborted &&
    Date.now() < deadline
  ) {
    await sleepAbortable(1500, runCtx.abort.signal)
    if (runCtx.abort.signal.aborted || activeRun?.token !== runCtx.token) return

    // Live: a computer that is asleep then slows this loop down instead of being read around.
    const detail = await client
      .getConversation(runCtx.sessionId, runCtx.teamId, { omitMessages: true, live: true })
      .catch(() => null)

    if (activeRun?.token !== runCtx.token) return
    // Only attach when the server is executing THIS queued stream, never an older active run.
    if (detail?.activeRun?.streamId === expectedStreamId) {
      runCtx.streamId = expectedStreamId
      runCtx.statusNotice = ''
      await resumeStreamLoop(runCtx, 0)

      return
    }
    const full = await client
      .getConversation(runCtx.sessionId, runCtx.teamId, { live: true })
      .catch(() => null)

    if (activeRun?.token !== runCtx.token) return
    if (full && !detail?.activeRun) {
      const userIdx = full.messages.findIndex((m) => m.id === userMessageId)
      const hasAssistantReplyAfter =
        userIdx >= 0 && full.messages.slice(userIdx + 1).some((m) => m.role === 'assistant')

      if (hasAssistantReplyAfter) {
        messages = full.messages
        runCtx.state.terminal = 'complete'
        runCtx.statusNotice = ''

        return
      }
    }
  }
}

async function recoverInterruptedStream(runCtx: ActiveRunContext): Promise<void> {
  if (!client) return
  await resumeStreamLoop(runCtx, runCtx.state.receivedFrames)
}

async function resumeStreamLoop(runCtx: ActiveRunContext, initialOffset: number): Promise<void> {
  if (!client) return
  let offset = initialOffset

  for (let attempt = 0; attempt < 3; attempt++) {
    if (activeRun?.token !== runCtx.token || runCtx.abort.signal.aborted) return
    runCtx.statusNotice = attempt > 0 ? t('reconnectingStatus') : ''
    refreshChatArea()

    try {
      await client.sendChatTurn({
        sessionId: runCtx.sessionId,
        teamId: runCtx.teamId,
        streamId: runCtx.streamId,
        messages: [],
        resume: true,
        resumeFrom: offset,
        signal: runCtx.abort.signal,
        onFrame: (frame) => {
          if (activeRun?.token !== runCtx.token) return
          runCtx.statusNotice = ''
          runCtx.state = applyChatSseFrame(runCtx.state, frame, t('serverApprovalTitle'))
          if (runCtx.state.errorText) {
            errorBanner = runCtx.state.errorText
            updateErrorBanner()
          }
          refreshChatArea()
        },
      })
    } catch {
      // Transient drop or run finished on server; check status below.
    }

    if (runCtx.state.terminal !== 'none' || runCtx.state.errorText) return
    offset = runCtx.state.receivedFrames
    await sleepAbortable(1000 * (attempt + 1), runCtx.abort.signal)
    if (activeRun?.token !== runCtx.token) return

    const status = await client
      .getConversation(runCtx.sessionId, runCtx.teamId, { omitMessages: true })
      .catch(() => null)

    if (activeRun?.token !== runCtx.token) return
    if (!status?.activeRun || status.activeRun.streamId !== runCtx.streamId) {
      await reconcileConversation(runCtx.teamId, runCtx.sessionId)
      runCtx.state.terminal = 'complete'

      return
    }
  }
}

/** A server that is being replaced ends the stream; the answer goes on in another, as a new run. */
async function followHandedOver(runCtx: ActiveRunContext): Promise<void> {
  const current = () => activeRun?.token === runCtx.token && !runCtx.abort.signal.aborted
  let deadline = Date.now() + HAND_OVER_MS

  while (client && current() && wasHandedOver(runCtx.state) && Date.now() < deadline) {
    runCtx.statusNotice = t('reconnectingStatus')
    refreshChatArea()
    await sleepAbortable(1000, runCtx.abort.signal)
    if (!current()) return
    const detail = await client.getConversation(runCtx.sessionId, runCtx.teamId).catch(() => null)

    if (!current()) return
    if (detail?.activeRun) {
      messages = detail.messages
      showWaitingApprovals(detail.approvalCards)
      runCtx.streamId = detail.activeRun.streamId
      runCtx.state = createStreamTurnState()
      await resumeStreamLoop(runCtx, 0)
      deadline = Date.now() + HAND_OVER_MS
    } else if (detail && answeredSince(runCtx.state, detail.messages)) {
      messages = detail.messages
      runCtx.state = { ...createStreamTurnState(), terminal: 'complete' }
    }
  }
  runCtx.statusNotice = ''
}

async function attachToActiveServerRun(
  teamId: string,
  sessionId: string,
  activeStreamId: string,
  resumeFrom: number,
): Promise<void> {
  if (!client) return
  const runToken = crypto.randomUUID()
  const runCtx: ActiveRunContext = {
    token: runToken,
    teamId,
    sessionId,
    streamId: activeStreamId,
    abort: new AbortController(),
    state: createStreamTurnState(),
    statusNotice: t('reconnectingStatus'),
  }

  activeRun = runCtx
  updateSendButton()
  refreshChatArea()

  try {
    await resumeStreamLoop(runCtx, resumeFrom)
    await followHandedOver(runCtx)
    if (activeRun?.token === runToken) await finalizeCompletedRun(runCtx)
  } finally {
    if (activeRun?.token === runToken) {
      activeRun = null
      updateSendButton()
      refreshChatArea()
      void consumePendingXMention()
    }
  }
}

async function finalizeCompletedRun(runCtx: ActiveRunContext): Promise<void> {
  const startClient = client

  if (!startClient) return
  if (activeTeamId !== runCtx.teamId || activeSessionId !== runCtx.sessionId) return
  isExistingConversation = true
  if (runCtx.state.text.trim()) {
    messages = [
      ...messages,
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        parts: [{ type: 'text', text: runCtx.state.text }],
      },
    ]
  } else if (runCtx.state.errorText) {
    messages = [
      ...messages,
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        parts: [{ type: 'text', text: `⚠️ ${runCtx.state.errorText}` }],
      },
    ]
  } else if (runCtx.state.terminal === 'paused') {
    errorBanner = (!wasHandedOver(runCtx.state) && runCtx.state.pauseReason) || t('turnPaused')
    updateErrorBanner()
  }

  await saveSettings({ lastSessionId: runCtx.sessionId })
  if (client !== startClient) return
  const knownIds = new Set([
    ...(bergaSessionId ? [bergaSessionId] : []),
    ...bots.map((b) => b.sessionId),
    ...conversations.map((c) => c.sessionId),
  ])

  if (!knownIds.has(runCtx.sessionId)) {
    const refreshed = await startClient.listConversations(runCtx.teamId).catch(() => conversations)
    const botIds = new Set(bots.map((b) => b.sessionId))

    if (client !== startClient) return
    if (activeTeamId === runCtx.teamId) {
      conversations = refreshed.filter(
        (c) => c.sessionId !== bergaSessionId && !c.berga && !botIds.has(c.sessionId) && !c.avatar,
      )
    }
  }
  const [detail, latestDownloads] = await Promise.all([
    startClient
      .getConversation(runCtx.sessionId, runCtx.teamId, { omitMessages: true })
      .catch(() => null),
    startClient.listConversationDownloads(runCtx.teamId, runCtx.sessionId).catch(() => null),
  ])

  if (client !== startClient) return
  if (activeTeamId !== runCtx.teamId || activeSessionId !== runCtx.sessionId) return
  if (detail?.runtimeId) conversationLockedRuntimeId = detail.runtimeId
  if (latestDownloads) downloadGroups = latestDownloads
  await refreshModelOptions()
  populateSelectors()
  refreshChatArea()
}

async function reconcileConversation(teamId: string, sessionId: string): Promise<void> {
  if (!client || activeTeamId !== teamId || activeSessionId !== sessionId) return
  const startClient = client
  const loaded = await startClient.getConversation(sessionId, teamId).catch(() => null)

  if (
    loaded &&
    client === startClient &&
    activeTeamId === teamId &&
    activeSessionId === sessionId
  ) {
    messages = loaded.messages
    const downloads = await startClient
      .listConversationDownloads(teamId, sessionId)
      .catch(() => downloadGroups)

    if (client !== startClient) return
    downloadGroups = downloads
    refreshChatArea()
  }
}

async function handleDownloadFile(
  groupId: string,
  fileId: string | undefined,
  fileName: string,
): Promise<void> {
  if (!client || !activeTeamId) return
  try {
    const resolved = await client.resolveTransferDownloadUrls(activeTeamId, groupId)
    const match =
      (fileId ? resolved.files.find((f) => f.id === fileId) : undefined) ??
      resolved.files.find((f) => f.fileName === fileName) ??
      resolved.files.find((f) => Boolean(f.downloadUrl))

    if (!match?.downloadUrl) {
      throw new Error('Link de download indisponível ou expirado.')
    }
    const anchor = document.createElement('a')

    anchor.href = match.downloadUrl
    anchor.download = match.fileName || fileName
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } catch (err) {
    errorBanner = err instanceof Error ? err.message : String(err)
    updateErrorBanner()
  }
}

function allPendingApprovals(): ApprovalCardData[] {
  const fromRun = activeRun?.state.serverApprovals ?? []
  const seen = new Set<string>()
  const merged: ApprovalCardData[] = []

  for (const card of [...browserApprovals, ...fromRun, ...loadedServerApprovals]) {
    const key = `${card.kind}:${card.callId}`

    if (seen.has(key)) continue
    seen.add(key)
    merged.push(card)
  }

  return merged
}

async function handleApprovalDecision(card: ApprovalCardData, approved: boolean): Promise<void> {
  if (card.kind === 'browser') {
    browserApprovals = browserApprovals.filter((a) => a.callId !== card.callId)
    postBg({ type: 'approval-reply', callId: card.callId, approved })
    refreshChatArea()

    return
  }

  if (!client || !activeTeamId) return
  const targetSessionId = activeRun?.sessionId ?? activeSessionId
  const targetTeamId = activeRun?.teamId ?? activeTeamId

  setServerApprovalBusy(card.callId, true)
  refreshChatArea()

  try {
    await client.decideToolApproval(
      targetSessionId,
      targetTeamId,
      card.callId,
      approved ? 'allow' : 'reject',
      card.waitId,
      crypto.randomUUID(),
    )
    removeServerApproval(card.callId)
  } catch (err) {
    if (err instanceof MexericaApiError && err.status === 409) {
      removeServerApproval(card.callId)
      errorBanner = t('approvalExpired')
    } else {
      setServerApprovalBusy(card.callId, false)
      errorBanner = err instanceof Error ? err.message : String(err)
    }
    updateErrorBanner()
  }
  refreshChatArea()
}

function setServerApprovalBusy(callId: string, busy: boolean): void {
  if (activeRun) {
    activeRun.state = {
      ...activeRun.state,
      serverApprovals: activeRun.state.serverApprovals.map((a) =>
        a.callId === callId ? { ...a, busy } : a,
      ),
    }
  }
  loadedServerApprovals = loadedServerApprovals.map((a) =>
    a.callId === callId ? { ...a, busy } : a,
  )
}

function removeServerApproval(callId: string): void {
  if (activeRun) {
    activeRun.state = {
      ...activeRun.state,
      serverApprovals: activeRun.state.serverApprovals.filter((a) => a.callId !== callId),
    }
  }
  loadedServerApprovals = loadedServerApprovals.filter((a) => a.callId !== callId)
}

function refreshChatArea(): void {
  const list = document.getElementById('chat-list')

  if (!list) return
  setDetectCode(settings.detectCode)
  renderMessagesList({
    container: list,
    messages,
    streamingText: activeRun?.state.text ?? '',
    statusNotice: activeRun?.statusNotice || compactNotices.get(activeSessionId)?.text,
    question: compactNotices.get(activeSessionId)?.question,
    tools: activeRun?.state.tools ?? [],
    approvals: allPendingApprovals(),
    handoffs: pendingHandoffs,
    onApprove: (card, approved) => {
      void handleApprovalDecision(card, approved)
    },
    onHandoffContinue: (callId) => {
      pendingHandoffs = pendingHandoffs.filter((h) => h.callId !== callId)
      postBg({ type: 'handoff-continue', callId })
      refreshChatArea()
    },
    downloadGroups,
    onDownloadFile: handleDownloadFile,
    activeEntity: activeEntityInfo(),
    bergaSessionId: bergaSessionId || undefined,
    bots,
    onSelectBot: (sessionId) => {
      void selectConversationTarget(sessionId)
    },
    onQuickUsePage: () => void attachCurrentPage(),
    onQuickAnnotate: () => void startAnnotation(),
  })
}

function renderComposerTray(): void {
  const tray = document.getElementById('composer-tray')
  const annotateLbl = document.getElementById('lbl-annotate')

  if (annotateLbl) annotateLbl.textContent = annotating ? t('annotating') : t('annotate')
  if (!tray) return
  tray.replaceChildren()
  updateErrorBanner()

  if (attachedPage) {
    const pill = document.createElement('span')

    pill.className = 'tray-pill'
    const label = attachedPage.annotations?.length
      ? `${attachedPage.title} · ${t('annotationsAttached', { n: attachedPage.annotations.length })}`
      : attachedPage.title
    const text = document.createElement('span')

    text.textContent = label
    const x = document.createElement('button')

    x.type = 'button'
    x.innerHTML = ICONS.x
    x.addEventListener('click', () => {
      attachedPage = null
      renderComposerTray()
    })
    pill.append(text, x)
    tray.appendChild(pill)
  }

  for (let i = 0; i < attachedFiles.length; i++) {
    const file = attachedFiles[i]!
    const pill = document.createElement('span')

    pill.className = 'tray-pill tray-pill--file'
    if (file.previewUrl) {
      const thumb = document.createElement('img')

      thumb.className = 'tray-thumb'
      thumb.src = file.previewUrl
      thumb.alt = file.name
      pill.appendChild(thumb)
    }
    if (file.tag) {
      const tagBtn = document.createElement('button')

      tagBtn.type = 'button'
      tagBtn.className = 'tray-tag-btn'
      tagBtn.textContent = file.tag
      tagBtn.title = t('insertTagHint', { tag: file.tag })
      tagBtn.addEventListener('click', () => insertTextAtCursor(file.tag!))
      pill.appendChild(tagBtn)
    }
    const text = document.createElement('span')

    text.textContent = file.name
    text.title = file.name
    const sizeText = formatFileSize(file.size)
    const x = document.createElement('button')

    x.type = 'button'
    x.className = 'tray-remove-btn'
    x.innerHTML = ICONS.x
    x.addEventListener('click', () => {
      attachedFiles.splice(i, 1)
      syncAttachmentTags()
      renderComposerTray()
    })
    pill.appendChild(text)
    if (sizeText) {
      const sz = document.createElement('span')

      sz.className = 'tray-size'
      sz.textContent = sizeText
      pill.appendChild(sz)
    }
    pill.appendChild(x)
    tray.appendChild(pill)
  }
}

function resetTabsForSession(): void {
  const sessionKey = currentSessionKey()

  if (tabsSessionKey === sessionKey) return
  tabsSessionKey = sessionKey
  managedTabs = []
  tabControlRequests.clear()
  tabControlError = ''
  allowedPrimaryTab = null
}

function renderTabsBar(): void {
  const bar = document.getElementById('bg-tabs-bar')

  if (!bar) return
  resetTabsForSession()
  renderBrowserTabs(bar, {
    tabs: managedTabs,
    open: tabsListOpen,
    error: tabControlError,
    pending: new Set(tabControlRequests.keys()),
    onToggle: (open) => {
      tabsListOpen = open
    },
    onFocus: (tabId) => postBg({ type: 'focus-tab', tabId }),
    onCloseAll: () => postBg({ type: 'close-session-tabs' }),
    onControl: (tab) => {
      if (!bgPortConnected) {
        tabControlError = t('tabControlNotConfirmed')
        renderTabsBar()

        return
      }
      if (tabControlRequests.has(tab.tabId)) return
      const requestId = crypto.randomUUID()

      tabControlRequests.set(tab.tabId, requestId)
      tabControlError = ''
      if (tab.tabId === allowedPrimaryTab) {
        void bridge.syncMeta({ tabId: undefined })
      }
      const posted = postBg({
        type: tab.control === 'person' ? 'return-tab' : 'take-tab',
        tabId: tab.tabId,
        sessionKey: tabsSessionKey,
        requestId,
      })

      if (!posted) {
        tabControlRequests.delete(tab.tabId)
        tabControlError = t('tabControlNotConfirmed')
      }
      renderTabsBar()
    },
  })
}

function updateStatusIndicator(): void {
  const dot = document.getElementById('status-dot')

  if (!dot) return
  const fullyOnline = bridgeStatus === 'connected' && bgPortConnected
  const isConnecting =
    bridgeStatus === 'connecting' || (bridgeStatus === 'connected' && !bgPortConnected)

  dot.classList.toggle('online', fullyOnline)
  dot.classList.toggle('connecting', !fullyOnline && isConnecting)
  dot.title = fullyOnline ? t('connected') : isConnecting ? t('connecting') : t('disconnected')
}

function updateWorkingBanner(): void {
  const banner = document.getElementById('working-banner')
  const text = document.getElementById('working-text')

  if (!banner || !text) return
  banner.hidden = !workingLabel
  text.textContent = workingLabel
}

/** Says why nothing went out, with the way to another model. */
function showModelRefusal(verdict: Exclude<ModelVerdict, 'allowed'>): void {
  modelRefusal = t(verdict === 'refused' ? 'modelRefused' : 'modelUnknown')
  errorBanner = modelRefusal
  updateErrorBanner()
  // It may have been changed elsewhere: the list has to show the one refused.
  void refreshModelOptions()
}

function openModelPicker(): void {
  const drawer = document.getElementById('prefs-drawer')

  if (drawer) drawer.hidden = false
  document.getElementById('sel-model')?.focus()
}

function updateErrorBanner(): void {
  const banner = document.getElementById('error-banner')

  if (!banner) return
  const text = overFileLimit()
    ? t('maxFilesReached', { n: MAX_ATTACHMENTS })
    : errorBanner || unsentNotice()

  banner.hidden = !text
  // Screen readers read each change aloud.
  if (banner.firstChild?.textContent === text) return
  banner.textContent = text
  if (!text || text !== modelRefusal) return
  const choose = document.createElement('button')

  choose.type = 'button'
  choose.className = 'error-banner-action'
  choose.textContent = t('modelChoose')
  choose.addEventListener('click', openModelPicker)
  banner.append(choose)
}

function updateSendButton(): void {
  const btn = document.getElementById('btn-send')

  if (!btn) return
  const stopping = Boolean(activeRun)

  if (stopping && !btn.classList.contains('stopping')) stopShownAt = performance.now()
  btn.classList.toggle('stopping', stopping)
  btn.innerHTML = stopping ? ICONS.stopSquare : ICONS.sendArrow
  btn.title = stopping ? t('stop') : t('send')
  btn.setAttribute('aria-label', stopping ? t('stop') : t('send'))
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

function dataUrlToBlob(dataUrl: string, fallbackType: string): Blob {
  const [header, payload] = dataUrl.split(',', 2)
  const mimeMatch = /^data:([^;]+)/.exec(header ?? '')
  const mime = mimeMatch?.[1] || fallbackType
  const raw = atob(payload ?? '')
  const bytes = new Uint8Array(raw.length)

  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)

  return new Blob([bytes], { type: mime })
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()

      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }

    signal.addEventListener('abort', onAbort, { once: true })
  })
}

void init()
