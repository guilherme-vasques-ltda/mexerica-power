// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Keep this value in sync with ATLAS_ERROR_SENTINEL in electron/atlas.ts —
// the main/renderer split prevents a direct import.
const ATLAS_ERROR_SENTINEL = '__ATLAS_API_ERROR__'

export type AtlasError = {
  message: string
  code?: string
  details?: unknown
}

/** A failure in the shape the atlas helper throws, so one reworded here is read back the same way. */
export function atlasError(error: AtlasError): Error {
  return new Error(`${ATLAS_ERROR_SENTINEL}${JSON.stringify(error)}`)
}

// Errors thrown by the atlas IPC `call()` helper encode `{message, code, details}`
// into Error.message under a sentinel prefix (custom Error fields don't survive
// the main→renderer hop). Recover the structured payload here.
//
// Electron's `ipcRenderer.invoke` wraps rejections with a prefix like
// `Error invoking remote method 'atlas:foo': Error: ...`, so the sentinel
// can be embedded mid-string — locate it with `indexOf`, not `startsWith`.
export function parseAtlasError(e: unknown): AtlasError {
  const raw = e instanceof Error ? e.message : String(e)
  const idx = raw.indexOf(ATLAS_ERROR_SENTINEL)

  if (idx === -1) return { message: withoutIpcWrapper(raw) || raw }
  try {
    const parsed = JSON.parse(raw.slice(idx + ATLAS_ERROR_SENTINEL.length)) as AtlasError

    if (typeof parsed?.message === 'string') return parsed
  } catch {
    // fall through
  }

  return { message: raw }
}

// `ipcRenderer.invoke` rejections arrive as
// `Error invoking remote method 'agent:foo': Error: <message>`. The group is the error's name.
const IPC_WRAPPER = /^Error invoking remote method '[^']*':\s*([A-Za-z]*Error:\s*)?/

/** The text without Electron's wrapper. A name other than a plain `Error:` stays. */
function withoutIpcWrapper(raw: string): string {
  return raw
    .replace(IPC_WRAPPER, '$1')
    .replace(/^Error:\s*/i, '')
    .trim()
}

// Whitelist gate for error toasts (consumed by toast.apiError). Only failures
// the backend deliberately produced — a structured {code, message} recovered
// from the atlas sentinel — surface to the user: their messages are authored
// by our own error handler, so they are always meaningful. Everything else
// (network/TLS failures, proxy bodies, IPC wrapper noise, unexpected
// exceptions) reads as garbage in a toast and is suppressed; toast.apiError
// reports those to PostHog instead so failure rates stay queryable.
// subscription_required must reach the user: only a turn they started raises it.
export type ErrorToastDecision =
  { action: 'show'; description: string } | { action: 'suppress'; reason: 'unexpected_error' }

// Hono's router 404 — "Route GET /teams/abc/database-connections not found".
// The backend authored it, so it clears the whitelist, but it describes app ↔
// backend version skew, not anything the user did. Backends before the
// route_not_found code label it 'not_found', which real "Conversation not
// found" business errors also use, so those are matched by message shape.
const ROUTE_NOT_FOUND_MESSAGE = /^Route [A-Z]+ \S* not found$/

export function isRouteNotFound(parsed: AtlasError): boolean {
  if (parsed.code === 'route_not_found') return true

  return parsed.code === 'not_found' && ROUTE_NOT_FOUND_MESSAGE.test(parsed.message)
}

export function decideErrorToast(e: unknown): ErrorToastDecision {
  const parsed = parseAtlasError(e)

  if (isRouteNotFound(parsed)) {
    return { action: 'suppress', reason: 'unexpected_error' }
  }
  if (parsed.code !== undefined) {
    return { action: 'show', description: parsed.message }
  }

  return { action: 'suppress', reason: 'unexpected_error' }
}

export function safeApiErrorDescription(
  e: unknown,
  describe: (code: string | undefined) => string,
  networkFallback: string,
): string | undefined {
  const { code } = parseAtlasError(e)

  if (decideErrorToast(e).action === 'show') return describe(code)
  if (code === undefined && !isAccountGone(e) && isNetworkError(e)) return networkFallback

  return undefined
}

/**
 * Opening a chat failed because this reader can never see it: it is private to
 * people they are not, or it was deleted. The backend answers both with the
 * same 404 so a link never reveals that a private chat exists, so the two read
 * as one state. Offline, 5xx and version skew are not this: they can succeed on
 * a retry.
 */
export function isConversationUnavailable(e: unknown): boolean {
  if (parseAtlasError(e).code === 'forbidden') return true

  return isNotFound(e)
}

/** The backend says the requested resource does not exist. A route missing on
 *  an older backend is version skew, not this. */
export function isNotFound(e: unknown): boolean {
  const parsed = parseAtlasError(e)

  return parsed.code === 'not_found' && !isRouteNotFound(parsed)
}

/** The backend refused the stored session itself (expired, revoked, or signed
 *  by another deployment); no retry can succeed, only signing in again. */
export function isSessionRejected(e: unknown): boolean {
  return parseAtlasError(e).code === 'unauthorized'
}

/** No server put this failure in words: main gave it one of its own codes
 *  (electron/mexerica/failure-text.ts). The request may have gone through all the same. */
export function isUnanswered(e: unknown): boolean {
  const { code } = parseAtlasError(e)

  return code === 'server_unreachable' || code === 'request_failed'
}

/** The account has yet to accept the current Terms and Privacy Policy. The screen that asks for it
 *  covers the workspace (LegalConsentGate), so no toast or report repeats it. */
export function isLegalConsentRequired(e: unknown): boolean {
  return parseAtlasError(e).code === 'legal_consent_required'
}

/** A connection's grant expired or was revoked (`<provider>_reconnect_required`);
 *  no retry can succeed until someone reconnects it. */
export function isReconnectRequired(e: unknown): boolean {
  return parseAtlasError(e).code?.endsWith('_reconnect_required') ?? false
}

/** The request outlived its account: a sign-out or account switch aborted it,
 *  or it went out after sign-out dropped the token and before the window
 *  reloaded. The window reloads into the next account; nothing failed. Only
 *  the message crosses IPC, so this reads the message. */
export function isAccountGone(e: unknown): boolean {
  const raw = e instanceof Error ? e.message : String(e)

  return raw.includes('AccountChangedError') || raw.endsWith('Error: Not signed in')
}

// Transient network-layer failures: offline, DNS lookup failure, connection
// refused/reset/timeout, or a request that exceeded its `AbortSignal.timeout()`
// budget. The main-process `fetch` surfaces these as a raw `TypeError: fetch
// failed` or a `TimeoutError: The operation was aborted due to timeout` (no
// atlas sentinel), so they read as opaque errors. The failed request itself
// stays rejected and must be retried (nothing here auto-recovers it) — but the
// underlying condition clears once connectivity returns or the backend catches
// up.
export function isNetworkError(e: unknown): boolean {
  const raw = (e instanceof Error ? e.message : String(e)).toLowerCase()

  return (
    raw.includes('fetch failed') ||
    // The main process's wording for an unanswered Kubernetes request.
    raw.includes("can't reach this cluster's api server") ||
    raw.includes('backend request failed') ||
    raw.includes('failed to fetch') ||
    raw.includes('networkerror when attempting to fetch resource') ||
    // Safari, where the web page runs: one wording for every request that got no answer.
    /(?:^|typeerror: )load failed/u.test(raw) ||
    raw.includes('the network connection was lost') ||
    raw.includes('the internet connection appears to be offline') ||
    raw.includes('enotfound') ||
    raw.includes('econnrefused') ||
    raw.includes('econnreset') ||
    raw.includes('etimedout') ||
    raw.includes('eai_again') ||
    raw.includes('getaddrinfo') ||
    // Chromium's network stack (main-process net.fetch): net::ERR_CONNECTION_REFUSED, …
    raw.includes('net::err_') ||
    raw.includes('operation was aborted') ||
    raw.includes('aborted due to timeout') ||
    raw.includes('timed out') ||
    // undici fetch throws "Connect Timeout Error" / "Headers Timeout Error" /
    // "Body Timeout Error" — none of which contain "timed out". Match the
    // "timeout error" phrase specifically rather than a bare "timeout" so
    // app-level timeouts (e.g. a "query timeout" from the backend) still toast.
    raw.includes('timeout error') ||
    // Node TLS: "Client network socket disconnected before secure TLS
    // connection was established" — carries no ECONN* code in the message.
    raw.includes('socket disconnected') ||
    raw.includes('socket hang up')
  )
}

const failedChanges = new WeakSet<object>()

/** Every failed mutation comes through here before its own `onError` (lib/query/client.ts). */
export function noteFailedChange(e: unknown): void {
  if (typeof e === 'object' && e) failedChanges.add(e)
}

/** A change somebody made got no answer: they always hear it, where a read would stay quiet. */
export const isUnansweredChange = (e: unknown): boolean =>
  typeof e === 'object' &&
  e !== null &&
  failedChanges.has(e) &&
  isNetworkError(e) &&
  !isAccountGone(e)
