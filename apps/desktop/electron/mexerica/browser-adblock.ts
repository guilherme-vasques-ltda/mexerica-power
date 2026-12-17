import {
  AGENT_TAB_PREF_KEY,
  BLOCKED_TRACKER_DOMAINS,
  isBlockedTrackerUrl,
  parseAgentTabToken,
} from './browser-adblock-rules.ts'

import type { App, OnBeforeRequestListenerDetails, Session, WebContents } from 'electron'

export { BLOCKED_TRACKER_DOMAINS, isBlockedTrackerUrl, parseAgentTabToken }

const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled'])
const REQUEST_URL_FILTERS = ['*://*/*']
const BROWSER_PARTITION = 'persist:browser'
const DEFAULT_PRE_ATTACH_TIMEOUT_MS = 20_000

type RequestDetails = Pick<OnBeforeRequestListenerDetails, 'url' | 'webContentsId' | 'resourceType'>
type RequestCallback = (response: { cancel?: boolean }) => void

export type AdblockSession = {
  webRequest?: {
    onBeforeRequest?: (
      filter: { urls: string[] },
      listener: (details: RequestDetails, callback: RequestCallback) => void,
    ) => void
  }
}

export type AdblockWebContents = Pick<WebContents, 'id'> & {
  session?: AdblockSession
  getType?: () => string
  once(event: 'destroyed', listener: () => void): unknown
}

type WillAttachParams = {
  src?: string
  partition?: string
  webpreferences?: string
}

type WillAttachListener = (
  event: unknown,
  webPreferences: unknown,
  params?: WillAttachParams,
) => void

type DidAttachListener = (event: unknown, guest?: AdblockWebContents) => void
type WebContentsCreatedListener = (event: unknown, guest: AdblockWebContents) => void

export type AdblockHostWebContents = {
  on?: {
    (event: 'will-attach-webview', listener: WillAttachListener): unknown
    (event: 'did-attach-webview', listener: DidAttachListener): unknown
  }
  off?: {
    (event: 'will-attach-webview', listener: WillAttachListener): unknown
    (event: 'did-attach-webview', listener: DidAttachListener): unknown
  }
}

export type AdblockAppTarget = {
  on?: (event: 'web-contents-created', listener: WebContentsCreatedListener) => unknown
  off?: (event: 'web-contents-created', listener: WebContentsCreatedListener) => unknown
}

type PreAttachEntry = {
  state: 'waiting' | 'awaiting-guest' | 'done'
  targetSession?: AdblockSession
  env?: NodeJS.ProcessEnv
  timer: ReturnType<typeof setTimeout> | null
}

type HostPreAttachState = {
  entries: Set<PreAttachEntry>
  appTarget?: AdblockAppTarget
  onWillAttach: WillAttachListener
  onDidAttach: DidAttachListener
  onCreated: WebContentsCreatedListener
  appListening: boolean
}

const attachedSessions = new WeakSet<AdblockSession>()
const agentTabsBySession = new WeakMap<AdblockSession, Set<number>>()
const preAttachByHost = new WeakMap<AdblockHostWebContents, HostPreAttachState>()

/** Opt-out via `MEXERICA_BROWSER_ADBLOCK=0|false|off`. Enabled by default. */
export function isBrowserAdblockEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.MEXERICA_BROWSER_ADBLOCK?.trim().toLowerCase()

  return !raw || !DISABLED_VALUES.has(raw)
}

function ensureSessionTrackedSet(
  targetSession: AdblockSession,
  env?: NodeJS.ProcessEnv,
): Set<number> | null {
  const webRequest = targetSession.webRequest

  if (!webRequest?.onBeforeRequest) return null
  let trackedIds = agentTabsBySession.get(targetSession)

  if (!trackedIds) {
    trackedIds = new Set<number>()
    agentTabsBySession.set(targetSession, trackedIds)
  }
  if (!attachedSessions.has(targetSession)) {
    const ids = trackedIds

    attachedSessions.add(targetSession)
    webRequest.onBeforeRequest({ urls: REQUEST_URL_FILTERS }, (details, callback) => {
      if (
        !isBrowserAdblockEnabled(env) ||
        details.resourceType === 'mainFrame' ||
        details.webContentsId === undefined ||
        !ids.has(details.webContentsId)
      ) {
        callback({})

        return
      }
      callback(isBlockedTrackerUrl(details.url) ? { cancel: true } : {})
    })
  }

  return trackedIds
}

/**
 * Attaches tracker/ad blocking idempotently to the session of an agent `local_browser` tab.
 * Requests from non-agent user tabs sharing `persist:browser` are left untouched.
 */
export function attachAgentAdblock(contents: AdblockWebContents, env?: NodeJS.ProcessEnv): boolean {
  if (!isBrowserAdblockEnabled(env)) return false
  const targetSession = contents.session

  if (!targetSession) return false
  const trackedIds = ensureSessionTrackedSet(targetSession, env)

  if (!trackedIds) return false
  if (!trackedIds.has(contents.id)) {
    trackedIds.add(contents.id)
    contents.once('destroyed', () => {
      trackedIds.delete(contents.id)
    })
  }

  return true
}

function noop(): void {
  // No pre-attach registration was created.
}

function detachHostListeners(host: AdblockHostWebContents, state: HostPreAttachState): void {
  if (state.entries.size > 0) return
  host.off?.('will-attach-webview', state.onWillAttach)
  host.off?.('did-attach-webview', state.onDidAttach)
  if (state.appListening) {
    state.appTarget?.off?.('web-contents-created', state.onCreated)
    state.appListening = false
  }
  preAttachByHost.delete(host)
}

function finishEntry(
  host: AdblockHostWebContents,
  state: HostPreAttachState,
  entry: PreAttachEntry,
): void {
  if (entry.state === 'done') return
  entry.state = 'done'
  if (entry.timer) {
    clearTimeout(entry.timer)
    entry.timer = null
  }
  state.entries.delete(entry)
  detachHostListeners(host, state)
}

function claimAwaitingEntry(
  host: AdblockHostWebContents,
  state: HostPreAttachState,
  guest: AdblockWebContents | undefined,
): void {
  if (!guest || typeof guest.id !== 'number') return
  if (typeof guest.getType === 'function' && guest.getType() !== 'webview') return
  const matched = [...state.entries].find(
    (entry) =>
      entry.state === 'awaiting-guest' &&
      (!entry.targetSession || guest.session === entry.targetSession),
  )

  if (!matched) return
  attachAgentAdblock(guest, matched.env)
  finishEntry(host, state, matched)
}

function ensureHostPreAttachState(
  host: AdblockHostWebContents,
  appTarget?: AdblockAppTarget,
): HostPreAttachState {
  const existing = preAttachByHost.get(host)

  if (existing) return existing
  const state: HostPreAttachState = {
    entries: new Set(),
    appTarget,
    appListening: false,
    onWillAttach: (event, webPreferences, params) => {
      if (webPreferences && typeof webPreferences === 'object') {
        Reflect.deleteProperty(webPreferences, AGENT_TAB_PREF_KEY)
      }
      if ((event as { defaultPrevented?: boolean } | undefined)?.defaultPrevented) return
      if (params?.partition !== BROWSER_PARTITION) return
      if (!parseAgentTabToken(params.webpreferences)) return
      const waiting = [...state.entries].find((entry) => entry.state === 'waiting')

      if (!waiting) return
      waiting.state = 'awaiting-guest'
      if (!state.appListening && typeof state.appTarget?.on === 'function') {
        state.appTarget.on('web-contents-created', state.onCreated)
        state.appListening = true
      }
    },
    onCreated: (_event, guest) => {
      claimAwaitingEntry(host, state, guest)
    },
    onDidAttach: (_event, guest) => {
      claimAwaitingEntry(host, state, guest)
    },
  }

  preAttachByHost.set(host, state)
  host.on?.('will-attach-webview', state.onWillAttach)
  host.on?.('did-attach-webview', state.onDidAttach)

  return state
}

/**
 * Pre-registers an agent webview open on `host` using the tab's explicit `mexericaAgentTab`
 * identity from `will-attach-webview`, attaching adblock synchronously on `web-contents-created`
 * before Electron 45's `loadURL` begins (with `did-attach-webview` fallback). Unconditionally
 * detaches all listeners on `dispose()` or timeout, including after an orphan `will-attach-webview`.
 */
export function prepareAgentWebviewAdblock(options: {
  app?: AdblockAppTarget
  host?: AdblockHostWebContents
  session?: AdblockSession
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}): () => void {
  const { app, host, session, env, timeoutMs = DEFAULT_PRE_ATTACH_TIMEOUT_MS } = options

  if (!isBrowserAdblockEnabled(env)) return noop
  if (session) ensureSessionTrackedSet(session, env)
  if (!host || typeof host.on !== 'function' || typeof host.off !== 'function') return noop
  const state = ensureHostPreAttachState(host, app)
  const entry: PreAttachEntry = {
    state: 'waiting',
    targetSession: session,
    env,
    timer: null,
  }

  if (timeoutMs > 0) {
    entry.timer = setTimeout(() => finishEntry(host, state, entry), timeoutMs)
    if (
      typeof entry.timer === 'object' &&
      'unref' in entry.timer &&
      typeof entry.timer.unref === 'function'
    ) {
      entry.timer.unref()
    }
  }
  state.entries.add(entry)

  return () => {
    finishEntry(host, state, entry)
  }
}

/** Ensures Electron's `Session`, `WebContents`, and `App` stay assignable to our narrow contracts. */
export type ElectronSessionCheck = Session extends AdblockSession ? true : never
export type ElectronHostCheck = WebContents extends AdblockHostWebContents ? true : never
export type ElectronAppCheck = App extends AdblockAppTarget ? true : never
