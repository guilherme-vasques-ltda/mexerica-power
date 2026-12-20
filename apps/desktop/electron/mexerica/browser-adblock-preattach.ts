import {
  AGENT_TAB_PREF_KEY,
  normalizeUrlForMatch,
  parseAgentTabToken,
  urlsMatch,
} from './browser-adblock-rules.ts'

import type { AdblockSession, AdblockWebContents } from './browser-adblock-session.ts'

const BROWSER_PARTITION = 'persist:browser'
const DEFAULT_PRE_ATTACH_TIMEOUT_MS = 20_000

type WillAttachEvent = {
  defaultPrevented?: boolean
  preventDefault?: () => void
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

export function isWebviewGuestOfHost(
  guest: Pick<AdblockWebContents, 'getType' | 'hostWebContents'>,
  host: object,
): boolean {
  return guest.hostWebContents === host && (!guest.getType || guest.getType() === 'webview')
}

export type ProvisionalTracker = {
  isEnabled: (env?: NodeJS.ProcessEnv) => boolean
  ensureSession: (session: AdblockSession, env?: NodeJS.ProcessEnv) => void
  addProvisional: (session: AdblockSession, id: number, env?: NodeJS.ProcessEnv) => boolean
  releaseProvisional: (session: AdblockSession, id: number) => void
}

type PreAttachEntry = {
  state: 'waiting' | 'awaiting-guest' | 'claimed' | 'done'
  token: string
  targetSession?: AdblockSession
  expectedUrl: string | null
  env?: NodeJS.ProcessEnv
  willAttachEvent?: WillAttachEvent
  provisional?: { session: AdblockSession; id: number }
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

const preAttachByHost = new WeakMap<AdblockHostWebContents, HostPreAttachState>()

function noop(): void {
  // No pre-attach registration was created.
}

function syncAppListener(state: HostPreAttachState): void {
  const hasAwaiting = [...state.entries].some((entry) => entry.state === 'awaiting-guest')

  if (hasAwaiting && !state.appListening && typeof state.appTarget?.on === 'function') {
    state.appTarget.on('web-contents-created', state.onCreated)
    state.appListening = true
  } else if (!hasAwaiting && state.appListening) {
    state.appTarget?.off?.('web-contents-created', state.onCreated)
    state.appListening = false
  }
}

function detachHostIfIdle(host: AdblockHostWebContents, state: HostPreAttachState): void {
  syncAppListener(state)
  if (state.entries.size > 0) return
  host.off?.('will-attach-webview', state.onWillAttach)
  host.off?.('did-attach-webview', state.onDidAttach)
  preAttachByHost.delete(host)
}

function releaseEntryProvisional(entry: PreAttachEntry, tracker: ProvisionalTracker): void {
  const held = entry.provisional

  if (!held) return
  entry.provisional = undefined
  tracker.releaseProvisional(held.session, held.id)
}

function finishEntry(
  host: AdblockHostWebContents,
  state: HostPreAttachState,
  entry: PreAttachEntry,
  tracker: ProvisionalTracker,
): void {
  if (entry.state === 'done') return
  entry.state = 'done'
  entry.willAttachEvent = undefined
  releaseEntryProvisional(entry, tracker)
  if (entry.timer) {
    clearTimeout(entry.timer)
    entry.timer = null
  }
  state.entries.delete(entry)
  detachHostIfIdle(host, state)
}

function watchEventVeto(rawEvent: unknown, onVeto: () => void): WillAttachEvent | undefined {
  if (!rawEvent || typeof rawEvent !== 'object') return undefined
  const event = rawEvent as WillAttachEvent
  const original = event.preventDefault

  if (typeof original === 'function') {
    try {
      event.preventDefault = () => {
        original.call(event)
        onVeto()
      }
    } catch {
      // Non-writable event: microtask and defaultPrevented checks still catch vetoes.
    }
  }

  return event
}

function claimAwaitingEntry(
  host: AdblockHostWebContents,
  state: HostPreAttachState,
  guest: AdblockWebContents | undefined,
  fromAppEvent: boolean,
  tracker: ProvisionalTracker,
): void {
  if (!guest || typeof guest.id !== 'number') return
  if (typeof guest.getType === 'function' && guest.getType() !== 'webview') return
  if (fromAppEvent) {
    if (!isWebviewGuestOfHost(guest, host)) return
  } else if (
    guest.hostWebContents !== undefined &&
    guest.hostWebContents !== null &&
    guest.hostWebContents !== host
  ) {
    return
  }
  const guestUrl = typeof guest.getURL === 'function' ? guest.getURL() : ''

  for (const entry of state.entries) {
    if (entry.state !== 'awaiting-guest') continue
    if (entry.willAttachEvent?.defaultPrevented) {
      finishEntry(host, state, entry, tracker)
      continue
    }
    if (entry.targetSession && guest.session !== entry.targetSession) continue
    if (
      !fromAppEvent &&
      entry.expectedUrl &&
      guestUrl &&
      guestUrl !== 'about:blank' &&
      !urlsMatch(entry.expectedUrl, guestUrl)
    ) {
      continue
    }
    if (guest.session && tracker.addProvisional(guest.session, guest.id, entry.env)) {
      entry.provisional = { session: guest.session, id: guest.id }
      guest.once('destroyed', () => releaseEntryProvisional(entry, tracker))
    }
    entry.state = 'claimed'
    entry.willAttachEvent = undefined
    syncAppListener(state)

    return
  }
}

function ensureHostPreAttachState(
  host: AdblockHostWebContents,
  appTarget: AdblockAppTarget | undefined,
  tracker: ProvisionalTracker,
): HostPreAttachState {
  const existing = preAttachByHost.get(host)

  if (existing) {
    if (!existing.appTarget && appTarget) existing.appTarget = appTarget

    return existing
  }
  const state: HostPreAttachState = {
    entries: new Set(),
    appTarget,
    appListening: false,
    onWillAttach: (rawEvent, webPreferences, params) => {
      if (webPreferences && typeof webPreferences === 'object') {
        Reflect.deleteProperty(webPreferences, AGENT_TAB_PREF_KEY)
      }
      if (params?.partition !== BROWSER_PARTITION) return
      const parsedToken = parseAgentTabToken(params.webpreferences)

      if (!parsedToken) return
      const waiting = [...state.entries].find(
        (entry) =>
          entry.state === 'waiting' &&
          entry.token === parsedToken &&
          (!entry.expectedUrl || urlsMatch(entry.expectedUrl, params.src)),
      )

      if (!waiting) return
      // A vetoed will-attach-webview permanently discards its own reservation (never recycled to waiting).
      if ((rawEvent as WillAttachEvent | undefined)?.defaultPrevented) {
        finishEntry(host, state, waiting, tracker)

        return
      }
      waiting.state = 'awaiting-guest'
      waiting.willAttachEvent = watchEventVeto(rawEvent, () =>
        finishEntry(host, state, waiting, tracker),
      )
      syncAppListener(state)
      // Electron creates the guest synchronously right after will-attach-webview; if vetoed/aborted, discard permanently.
      queueMicrotask(() => {
        if (waiting.state === 'awaiting-guest') finishEntry(host, state, waiting, tracker)
      })
    },
    onCreated: (_event, guest) => claimAwaitingEntry(host, state, guest, true, tracker),
    onDidAttach: (_event, guest) => claimAwaitingEntry(host, state, guest, false, tracker),
  }

  preAttachByHost.set(host, state)
  host.on?.('will-attach-webview', state.onWillAttach)
  host.on?.('did-attach-webview', state.onDidAttach)

  return state
}

export function createPreAttachRegistration(
  options: {
    app?: AdblockAppTarget
    host?: AdblockHostWebContents
    session?: AdblockSession
    url?: string
    token: string
    env?: NodeJS.ProcessEnv
    timeoutMs?: number
  },
  tracker: ProvisionalTracker,
): () => void {
  const { app, host, session, url, token, env, timeoutMs = DEFAULT_PRE_ATTACH_TIMEOUT_MS } = options
  const normalizedToken = token.trim()

  if (!normalizedToken || !tracker.isEnabled(env)) return noop
  if (session) tracker.ensureSession(session, env)
  if (!host || typeof host.on !== 'function' || typeof host.off !== 'function') return noop
  const state = ensureHostPreAttachState(host, app, tracker)
  const entry: PreAttachEntry = {
    state: 'waiting',
    token: normalizedToken,
    targetSession: session,
    expectedUrl: normalizeUrlForMatch(url),
    env,
    timer: null,
  }

  if (timeoutMs > 0) {
    entry.timer = setTimeout(() => finishEntry(host, state, entry, tracker), timeoutMs)
    if (
      typeof entry.timer === 'object' &&
      'unref' in entry.timer &&
      typeof entry.timer.unref === 'function'
    ) {
      entry.timer.unref()
    }
  }
  state.entries.add(entry)

  return () => finishEntry(host, state, entry, tracker)
}
