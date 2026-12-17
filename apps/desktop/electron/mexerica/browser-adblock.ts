import { createPreAttachRegistration } from './browser-adblock-preattach.ts'
import {
  BLOCKED_TRACKER_DOMAINS,
  isBlockedTrackerUrl,
  parseAgentTabToken,
} from './browser-adblock-rules.ts'

import type { AdblockAppTarget, AdblockHostWebContents } from './browser-adblock-preattach.ts'
import type { AdblockSession, AdblockWebContents } from './browser-adblock-session.ts'
import type { App, Session, WebContents } from 'electron'

export { BLOCKED_TRACKER_DOMAINS, isBlockedTrackerUrl, parseAgentTabToken }
export type { AdblockAppTarget, AdblockHostWebContents, AdblockSession, AdblockWebContents }

const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled'])
const REQUEST_URL_FILTERS = ['*://*/*']

type SessionAdblockState = {
  permanentIds: Set<number>
  provisionalCounts: Map<number, number>
}

const sessionStates = new WeakMap<AdblockSession, SessionAdblockState>()

/** Opt-out via `MEXERICA_BROWSER_ADBLOCK=0|false|off`. Enabled by default. */
export function isBrowserAdblockEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.MEXERICA_BROWSER_ADBLOCK?.trim().toLowerCase()

  return !raw || !DISABLED_VALUES.has(raw)
}

function ensureSessionState(
  targetSession: AdblockSession,
  env?: NodeJS.ProcessEnv,
): SessionAdblockState | null {
  const webRequest = targetSession.webRequest

  if (!webRequest?.onBeforeRequest) return null
  const existing = sessionStates.get(targetSession)

  if (existing) return existing
  const state: SessionAdblockState = { permanentIds: new Set(), provisionalCounts: new Map() }

  sessionStates.set(targetSession, state)
  webRequest.onBeforeRequest({ urls: REQUEST_URL_FILTERS }, (details, callback) => {
    const id = details.webContentsId
    const tracked =
      id !== undefined && (state.permanentIds.has(id) || (state.provisionalCounts.get(id) ?? 0) > 0)

    if (!isBrowserAdblockEnabled(env) || details.resourceType === 'mainFrame' || !tracked) {
      callback({})

      return
    }
    callback(isBlockedTrackerUrl(details.url) ? { cancel: true } : {})
  })

  return state
}

/**
 * Permanently attaches tracker/ad blocking to a confirmed agent `local_browser` tab.
 * Non-agent user tabs sharing `persist:browser` are left untouched.
 */
export function attachAgentAdblock(contents: AdblockWebContents, env?: NodeJS.ProcessEnv): boolean {
  if (!isBrowserAdblockEnabled(env)) return false
  const targetSession = contents.session

  if (!targetSession) return false
  const state = ensureSessionState(targetSession, env)

  if (!state) return false
  if (!state.permanentIds.has(contents.id)) {
    state.permanentIds.add(contents.id)
    contents.once('destroyed', () => {
      state.permanentIds.delete(contents.id)
    })
  }

  return true
}

const provisionalTracker = {
  isEnabled: isBrowserAdblockEnabled,
  ensureSession: (targetSession: AdblockSession, env?: NodeJS.ProcessEnv) => {
    ensureSessionState(targetSession, env)
  },
  addProvisional: (targetSession: AdblockSession, id: number, env?: NodeJS.ProcessEnv): boolean => {
    const state = ensureSessionState(targetSession, env)

    if (!state) return false
    state.provisionalCounts.set(id, (state.provisionalCounts.get(id) ?? 0) + 1)

    return true
  },
  releaseProvisional: (targetSession: AdblockSession, id: number): void => {
    const state = sessionStates.get(targetSession)

    if (!state) return
    const next = (state.provisionalCounts.get(id) ?? 0) - 1

    if (next <= 0) state.provisionalCounts.delete(id)
    else state.provisionalCounts.set(id, next)
  },
}

/**
 * Pre-registers an agent webview open on `host` scoped by embedder, expected URL, and
 * `mexericaAgentTab` token. Marks the guest provisionally on `web-contents-created` before
 * Electron 45's `loadURL`, discards vetoes immediately, and rolls back provisional blocking on
 * `dispose()` unless confirmed by `attachAgentAdblock()`.
 */
export function prepareAgentWebviewAdblock(options: {
  app?: AdblockAppTarget
  host?: AdblockHostWebContents
  session?: AdblockSession
  url?: string
  token: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
}): () => void {
  return createPreAttachRegistration(options, provisionalTracker)
}

/** Ensures Electron's `Session`, `WebContents`, and `App` stay assignable to our narrow contracts. */
export type ElectronSessionCheck = Session extends AdblockSession ? true : never
export type ElectronHostCheck = WebContents extends AdblockHostWebContents ? true : never
export type ElectronAppCheck = App extends AdblockAppTarget ? true : never
