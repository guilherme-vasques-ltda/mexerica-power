// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LEGAL_CONSENT_SUPPORT } from '../../shared/mexerica/legal-consent.ts'
import { accountFailure, accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { apiUrl } from '../api-endpoint.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'
import { beginGet, notModified, OWN_CACHE, readJson } from '../conditional-get.ts'
import { backendFailure, tagRequest } from '../fetch-error.ts'
import { activeLocaleCode } from '../main/i18n.ts'
import { BOT_CAPABILITIES_ROUTE, sharedBotCapabilities } from '../mexerica/bot-capabilities.ts'
import {
  holdForLegalConsent,
  LEGAL_CONSENT_REQUIRED,
  legalConsentRefusal,
} from '../mexerica/legal-consent-hold.ts'

import { buildAtlasError } from './error.ts'
import { assertSafeRequestRoute } from './request-path.ts'

import type { SignedIn } from '../account-request.ts'

/** Expose the resolved backend base URL to the renderer. Used by features
 *  that need to construct public URLs (e.g. webhook URLs in TriggersView). */
export function getApiUrl(): string {
  return apiUrl()
}

// Default per-request timeout. Multi-region sweeps (e.g. Aliyun ECS/SWAS across
// a large fleet) pass a longer timeoutMs — the backend bounds itself below it.
const DEFAULT_TIMEOUT_MS = 15_000

/** Chromium's errors for a connection that was never made: the server cannot have acted. */
const NEVER_CONNECTED = new Set([
  'net::ERR_ADDRESS_UNREACHABLE',
  'net::ERR_CONNECTION_REFUSED',
  'net::ERR_CONNECTION_TIMED_OUT',
  'net::ERR_INTERNET_DISCONNECTED',
  'net::ERR_NAME_NOT_RESOLVED',
  'net::ERR_PROXY_CONNECTION_FAILED',
])

/**
 * Fetches `route` on the account's backend, retrying quick failures until the account changes. With
 * `once`, one the server may have received is not sent again.
 */
export async function fetchWithRetry(
  account: SignedIn,
  route: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  once = false,
): Promise<Response> {
  assertSafeRequestRoute(route)
  const attempts = 3
  const backoffMs = [500, 1500]
  let lastErr: unknown

  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`${account.api}${route}`, {
        ...init,
        signal: accountSignal(account, timeoutMs),
      })

      stillCurrent(account)

      return res
    } catch (e) {
      lastErr = accountFailure(account, e)
      // A quick failure (a dropped or changed connection) is worth another try.
      // One that used up the whole timeout would most likely wait on the same
      // dead connection again, so it fails now and the caller's next poll retries.
      if (account.signal.aborted || (e instanceof Error && e.name === 'TimeoutError')) break
      if (once && !(e instanceof Error && NEVER_CONNECTED.has(e.message))) break
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, backoffMs[i]))
    }
  }
  throw lastErr
}

/** The app language on every request, so the server answers errors in it (MEP-402). */
function languageHeaders(): Record<string, string> {
  return { 'accept-language': activeLocaleCode() }
}

async function errorBody(res: Response) {
  let message = `HTTP ${String(res.status)}`
  let code: string | undefined
  let details: unknown
  // Read as text first so a non-JSON body (proxy errors, plain-text 502s,
  // …) still surfaces something useful. Only try to parse JSON if the body
  // looks parseable; otherwise fall back to the raw text.
  const text = await res.text().catch(() => '')

  if (text) {
    try {
      const j = JSON.parse(text) as {
        error?: { message?: string; code?: string; details?: unknown }
      }

      if (j.error?.message) message = j.error.message
      code = j.error?.code
      details = j.error?.details
    } catch {
      message = text
    }
  }

  return { message, code, details }
}

type CallOptions = {
  /**
   * `false` never sends it again. `true` marks a POST that is safe to repeat: it only reads, or
   * the server knows the copy by its request id or ends up the same.
   */
  retry?: boolean
  timeoutMs?: number
  account?: SignedIn
  noRedirect?: boolean
  onHttpError?: (status: number) => void
}

export async function call<T>(
  method: string,
  route: string,
  body?: unknown,
  opts?: CallOptions,
): Promise<T> {
  assertSafeRequestRoute(route)
  const account = opts?.account ?? (await signedIn())

  stillCurrent(account)
  const ask = () => request<T>(account, method, route, body, opts)

  return method === 'GET' && route === BOT_CAPABILITIES_ROUTE && !opts?.onHttpError
    ? sharedBotCapabilities(account.signal, ask)
    : ask()
}

async function request<T>(
  account: SignedIn,
  method: string,
  route: string,
  body?: unknown,
  opts?: CallOptions,
): Promise<T> {
  const refusal = legalConsentRefusal(account, route)

  if (refusal !== null) {
    opts?.onHttpError?.(403)
    throw buildAtlasError(refusal, LEGAL_CONSENT_REQUIRED)
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${account.token}`,
    [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    ...LEGAL_CONSENT_SUPPORT,
    ...languageHeaders(),
  }
  const requestId = tagRequest(headers)
  const get = opts?.noRedirect ? undefined : beginGet(account, method, route, headers)
  const init: RequestInit = opts?.noRedirect
    ? { method, headers, redirect: 'error', cache: 'no-store' }
    : { method, headers, cache: OWN_CACHE }

  if (body instanceof Uint8Array) {
    init.body = body
    headers['content-type'] = 'application/octet-stream'
  } else if (body !== undefined) {
    init.body = JSON.stringify(body)
    headers['content-type'] = 'application/json'
  }
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  let res: Response

  try {
    res =
      opts?.retry === false
        ? await fetch(`${account.api}${route}`, {
            ...init,
            signal: accountSignal(account, timeoutMs),
          })
        : await fetchWithRetry(account, route, init, timeoutMs, method === 'POST' && !opts?.retry)
    stillCurrent(account)
  } catch (e) {
    throw backendFailure(accountFailure(account, e), route, requestId)
  }
  const unchanged = notModified(get, res)

  if (unchanged) return unchanged.value as T
  if (!res.ok) {
    opts?.onHttpError?.(res.status)
    const { message, code, details } = await errorBody(res)

    if (code === LEGAL_CONSENT_REQUIRED) holdForLegalConsent(account, message)
    throw buildAtlasError(message, code, details)
  }
  if (res.status === 204) return undefined as T
  const value = await readJson<T>(get, res)

  stillCurrent(account)

  return value
}

export async function callText(method: string, route: string): Promise<string> {
  assertSafeRequestRoute(route)
  const account = await signedIn()
  const headers: Record<string, string> = {
    authorization: `Bearer ${account.token}`,
    [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    ...languageHeaders(),
  }
  const requestId = tagRequest(headers)
  let res: Response

  try {
    res = await fetchWithRetry(account, route, { method, headers })
  } catch (error) {
    throw backendFailure(error, route, requestId)
  }
  const text = await res.text()

  stillCurrent(account)
  if (!res.ok) throw new Error(text || `HTTP ${String(res.status)}`)

  return text
}

export async function callMultipart<T>(
  route: string,
  fields: Record<string, string>,
  file: { filename: string; bytes: Uint8Array; contentType?: string },
  opts?: { timeoutMs?: number },
): Promise<T> {
  assertSafeRequestRoute(route)
  const account = await signedIn()
  const form = new FormData()

  for (const [key, value] of Object.entries(fields)) {
    form.append(key, value)
  }
  form.append(
    'file',
    new Blob([file.bytes], { type: file.contentType || 'application/octet-stream' }),
    file.filename,
  )
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const headers: Record<string, string> = {
    authorization: `Bearer ${account.token}`,
    [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    ...languageHeaders(),
  }
  const requestId = tagRequest(headers)
  let res: Response

  try {
    res = await fetchWithRetry(account, route, { method: 'POST', headers, body: form }, timeoutMs)
  } catch (e) {
    throw backendFailure(e, route, requestId)
  }
  if (!res.ok) {
    const { message, code, details } = await errorBody(res)

    throw buildAtlasError(message, code, details)
  }
  if (res.status === 204) return undefined as T
  const value = (await res.json()) as T

  stillCurrent(account)

  return value
}

export function appendQuery(
  route: string,
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value))
    }
  }
  const qs = query.toString()

  if (!qs) return route

  return `${route}${route.includes('?') ? '&' : '?'}${qs}`
}

export const withAwsRole = (route: string, roleId?: string): string =>
  appendQuery(route, { roleId })

export const withGcpServiceAccount = (route: string, serviceAccountId?: string): string =>
  appendQuery(route, { serviceAccountId })
