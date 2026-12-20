/**
 * Curated tracker and ad hostnames blocked for agent-driven local_browser tabs.
 * Kept narrow so sign-ins, OAuth flows, CDNs, captchas, payments and dashboards keep working.
 * Hosts that mix login SDKs/OAuth with tracking pixels (`facebook.com`, `connect.facebook.net`)
 * are filtered by path below.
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

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0'])

export const AGENT_TAB_PREF_KEY = 'mexericaAgentTab'

/** Extracts the agent dock-tab identifier propagated via `<webview webpreferences="...">`. */
export function parseAgentTabToken(webpreferences: string | undefined): string | null {
  if (!webpreferences) return null
  for (const part of webpreferences.split(',')) {
    const trimmed = part.trim()
    const eq = trimmed.indexOf('=')

    if (eq === -1) continue
    if (trimmed.slice(0, eq).trim() === AGENT_TAB_PREF_KEY) {
      const value = trimmed.slice(eq + 1).trim()

      return value || null
    }
  }

  return null
}

/** Normalizes a URL string for exact pre-attach matching across minor formatting differences. */
export function normalizeUrlForMatch(raw: string | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()

  if (!trimmed) return null
  try {
    return new URL(trimmed).href
  } catch {
    return trimmed
  }
}

/** True when `actual` matches the expected normalized URL of an agent open request. */
export function urlsMatch(expectedNormalized: string, actual: string | undefined): boolean {
  const actualNormalized = normalizeUrlForMatch(actual)

  return actualNormalized !== null && actualNormalized === expectedNormalized
}

function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host) || host.endsWith('.localhost')
}

function isFacebookPixelEndpoint(lowerPath: string): boolean {
  return lowerPath === '/tr' || lowerPath.startsWith('/tr/')
}

/**
 * Path-scoped blocking for hosts that serve both auth/login SDKs and tracking pixels.
 * Preserves Facebook OAuth (`/dialog/oauth`) and Login SDK (`/en_US/sdk.js`, `/all.js`, etc.)
 * while blocking Meta Pixel endpoints (`/tr`, `/fbevents.js`, `/signals/config/`, `/signals/plugins/`).
 */
function isBlockedHostPath(host: string, pathname: string): boolean {
  const lowerPath = pathname.toLowerCase()

  if (host === 'facebook.com' || host === 'www.facebook.com') {
    return isFacebookPixelEndpoint(lowerPath)
  }
  if (host !== 'connect.facebook.net' && !host.endsWith('.connect.facebook.net')) return false

  return (
    lowerPath.endsWith('/fbevents.js') ||
    lowerPath === '/signals/config' ||
    lowerPath.startsWith('/signals/config/') ||
    lowerPath.startsWith('/signals/plugins/') ||
    isFacebookPixelEndpoint(lowerPath)
  )
}

/** True when `rawUrl` is an HTTP(S) URL targeting a known tracker/ad domain or blocked tracking path. */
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
  if (isBlockedHostPath(host, parsed.pathname)) return true
  let candidate = host

  for (;;) {
    if (BLOCKED_TRACKER_DOMAINS.has(candidate)) return true
    const dot = candidate.indexOf('.')

    if (dot === -1) return false
    candidate = candidate.slice(dot + 1)
  }
}
