import { BLOCKED_TRACKER_DOMAINS, isBlockedTrackerUrl } from './browser-adblock-rules.ts'

import type { OnBeforeRequestListenerDetails, Session, WebContents } from 'electron'

export { BLOCKED_TRACKER_DOMAINS, isBlockedTrackerUrl }

const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled'])
const REQUEST_URL_FILTERS = ['*://*/*']
const BROWSER_PARTITION = 'persist:browser'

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
  getURL?: () => string
  once(event: 'destroyed', listener: () => void): unknown
}

type WillAttachParams = {
  src?: string
  partition?: string
}

type WillAttachListener = (
  event: unknown,
  webPreferences: unknown,
  params?: WillAttachParams,
) => void

type DidAttachListener = (event: unknown, guest?: AdblockWebContents) => void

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

type HostPreAttachState = {
  pendingUrls: string[]
  awaitingAttach: number
  onWillAttach: WillAttachListener
  onDidAttach: DidAttachListener
}

const attachedSessions = new WeakSet<AdblockSession>()
const agentTabsBySession = new WeakMap<AdblockSession, Set<number>>()
const preAttachByHost = new WeakMap<AdblockHostWebContents, HostPreAttachState>()

/** Opt-out via `MEXERICA_BROWSER_ADBLOCK=0|false|off`. Enabled by default. */
export function isBrowserAdblockEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.MEXERICA_BROWSER_ADBLOCK?.trim().toLowerCase()

  return !raw || !DISABLED_VALUES.has(raw)
}

function normalizeUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).href
  } catch {
    return rawUrl
  }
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

function cleanupPreAttachIfIdle(host: AdblockHostWebContents, state: HostPreAttachState): void {
  if (state.pendingUrls.length > 0 || state.awaitingAttach > 0) return
  host.off?.('will-attach-webview', state.onWillAttach)
  host.off?.('did-attach-webview', state.onDidAttach)
  preAttachByHost.delete(host)
}

function consumePendingUrl(pendingUrls: string[], rawUrl: string | undefined): boolean {
  if (!rawUrl) return false
  const normalized = normalizeUrl(rawUrl)
  const index = pendingUrls.indexOf(normalized)

  if (index === -1) return false
  pendingUrls.splice(index, 1)

  return true
}

function noop(): void {
  // No pre-attach registration was created.
}

/**
 * Pre-registers an agent webview open on `host` so the guest `WebContents` receives tracker
 * blocking on `did-attach-webview` before its initial navigation and `<head>` subresources fire
 * (earlier than `dom-ready`). Returns a dispose function to cancel the pending registration.
 */
export function prepareAgentWebviewAdblock(
  host: AdblockHostWebContents | undefined,
  url: string,
  targetSession?: AdblockSession,
  env?: NodeJS.ProcessEnv,
): () => void {
  if (!isBrowserAdblockEnabled(env)) return noop
  if (targetSession) ensureSessionTrackedSet(targetSession, env)
  if (!host || typeof host.on !== 'function' || typeof host.off !== 'function') return noop
  const normalized = normalizeUrl(url)
  let state = preAttachByHost.get(host)

  if (!state) {
    const nextState: HostPreAttachState = {
      pendingUrls: [],
      awaitingAttach: 0,
      onWillAttach: (_event, _webPreferences, params) => {
        if (params?.partition !== BROWSER_PARTITION) return
        if (consumePendingUrl(nextState.pendingUrls, params.src)) {
          nextState.awaitingAttach += 1
        }
      },
      onDidAttach: (_event, guest) => {
        if (!guest || typeof guest.id !== 'number') return
        if (nextState.awaitingAttach > 0) {
          nextState.awaitingAttach -= 1
          attachAgentAdblock(guest, env)
          cleanupPreAttachIfIdle(host, nextState)

          return
        }
        const guestUrl = typeof guest.getURL === 'function' ? guest.getURL() : undefined

        if (consumePendingUrl(nextState.pendingUrls, guestUrl)) {
          attachAgentAdblock(guest, env)
          cleanupPreAttachIfIdle(host, nextState)
        }
      },
    }

    state = nextState
    preAttachByHost.set(host, state)
    host.on('will-attach-webview', state.onWillAttach)
    host.on('did-attach-webview', state.onDidAttach)
  }
  state.pendingUrls.push(normalized)
  const activeState = state
  let disposed = false

  return () => {
    if (disposed) return
    disposed = true
    const index = activeState.pendingUrls.indexOf(normalized)

    if (index !== -1) activeState.pendingUrls.splice(index, 1)
    cleanupPreAttachIfIdle(host, activeState)
  }
}

/** Ensures Electron's `Session` and `WebContents` stay assignable to our narrow contracts. */
export type ElectronSessionCheck = Session extends AdblockSession ? true : never
export type ElectronHostCheck = WebContents extends AdblockHostWebContents ? true : never
