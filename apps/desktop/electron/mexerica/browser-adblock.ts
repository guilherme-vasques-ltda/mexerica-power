import type { OnBeforeRequestListenerDetails, Session, WebContents } from 'electron'

/**
 * Curated tracker and ad hostnames blocked for agent-driven local_browser tabs.
 * Kept narrow so sign-ins, OAuth flows, CDNs, captchas, payments and dashboards keep working.
 */
export const BLOCKED_TRACKER_DOMAINS: ReadonlySet<string> = new Set([
  // Google ads & analytics tags/beacons (dashboards live on analytics.google.com / tagmanager.google.com)
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'google-analytics.com',
  'googletagmanager.com',
  'googletagservices.com',
  'adservice.google.com',
  // Social tracking pixels & ad tags
  'connect.facebook.net',
  'analytics.tiktok.com',
  'ads-twitter.com',
  'snap.licdn.com',
  'px.ads.linkedin.com',
  'ct.pinterest.com',
  'bat.bing.com',
  // Ad networks & RTB exchanges
  'adnxs.com',
  'adsrvr.org',
  'amazon-adsystem.com',
  'casalemedia.com',
  'criteo.com',
  'criteo.net',
  'openx.net',
  'outbrain.com',
  'pubmatic.com',
  'rubiconproject.com',
  'taboola.com',
  'yieldmo.com',
  '3lift.com',
  'sharethrough.com',
  'moatads.com',
  'doubleverify.com',
  'adsafeprotected.com',
  // Analytics, session replay & telemetry trackers
  'scorecardresearch.com',
  'quantserve.com',
  'hotjar.com',
  'hotjar.io',
  'fullstory.com',
  'clarity.ms',
  'nr-data.net',
  'js-agent.newrelic.com',
  'api.segment.io',
  'cdn.segment.com',
  'api.mixpanel.com',
  'api-js.mixpanel.com',
  'cdn.mxpnl.com',
  'api2.amplitude.com',
  'cdn.amplitude.com',
  'heapanalytics.com',
  'mouseflow.com',
  'crazyegg.com',
  'chartbeat.com',
  'chartbeat.net',
  'omtrdc.net',
  'demdex.net',
  '2o7.net',
  'adobedtm.com',
  'krxd.net',
  'bluekai.com',
  'rlcdn.com',
  'tapad.com',
  'imrworldwide.com',
])

const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled'])
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0'])
const REQUEST_URL_FILTERS = ['*://*/*']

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
  once(event: 'destroyed', listener: () => void): unknown
}

const attachedSessions = new WeakSet<AdblockSession>()
const agentTabsBySession = new WeakMap<AdblockSession, Set<number>>()

/** Opt-out via `MEXERICA_BROWSER_ADBLOCK=0|false|off`. Enabled by default. */
export function isBrowserAdblockEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.MEXERICA_BROWSER_ADBLOCK?.trim().toLowerCase()

  return !raw || !DISABLED_VALUES.has(raw)
}

function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host) || host.endsWith('.localhost')
}

/** True when `rawUrl` is an HTTP(S) URL targeting a known tracker/ad domain or its subdomain. */
export function isBlockedTrackerUrl(rawUrl: string): boolean {
  let parsed: URL

  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  let host = parsed.hostname.toLowerCase()

  while (host.endsWith('.')) host = host.slice(0, -1)
  if (!host || isLocalHost(host)) return false
  let candidate = host

  for (;;) {
    if (BLOCKED_TRACKER_DOMAINS.has(candidate)) return true
    const dot = candidate.indexOf('.')

    if (dot === -1) return false
    candidate = candidate.slice(dot + 1)
  }
}

function installSessionHook(
  targetSession: AdblockSession,
  trackedIds: Set<number>,
  env?: NodeJS.ProcessEnv,
): void {
  if (attachedSessions.has(targetSession)) return
  const webRequest = targetSession.webRequest

  if (!webRequest?.onBeforeRequest) return
  attachedSessions.add(targetSession)
  webRequest.onBeforeRequest({ urls: REQUEST_URL_FILTERS }, (details, callback) => {
    if (
      !isBrowserAdblockEnabled(env) ||
      details.resourceType === 'mainFrame' ||
      details.webContentsId === undefined ||
      !trackedIds.has(details.webContentsId)
    ) {
      callback({})

      return
    }
    callback(isBlockedTrackerUrl(details.url) ? { cancel: true } : {})
  })
}

/**
 * Attaches tracker/ad blocking idempotently to the session of an agent `local_browser` tab.
 * Requests from non-agent user tabs sharing `persist:browser` are left untouched.
 */
export function attachAgentAdblock(contents: AdblockWebContents, env?: NodeJS.ProcessEnv): boolean {
  if (!isBrowserAdblockEnabled(env)) return false
  const targetSession = contents.session

  if (!targetSession?.webRequest?.onBeforeRequest) return false
  let trackedIds = agentTabsBySession.get(targetSession)

  if (!trackedIds) {
    trackedIds = new Set<number>()
    agentTabsBySession.set(targetSession, trackedIds)
  }
  installSessionHook(targetSession, trackedIds, env)
  if (!trackedIds.has(contents.id)) {
    const ids = trackedIds

    ids.add(contents.id)
    contents.once('destroyed', () => {
      ids.delete(contents.id)
    })
  }

  return true
}

/** Ensures `Session` from Electron stays assignable to `AdblockSession`. */
export type ElectronSessionCheck = Session extends AdblockSession ? true : never
