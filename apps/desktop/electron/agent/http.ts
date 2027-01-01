// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LEGAL_CONSENT_SUPPORT } from '../../shared/mexerica/legal-consent.ts'
import { accountFailure, accountSignal, signedIn, stillCurrent } from '../account-request.ts'
import { buildAtlasError } from '../atlas/error.ts'
import { assertSafeRequestRoute } from '../atlas/request-path.ts'
import { requestContext } from '../auth/request-context.ts'
import { authSession } from '../auth-session.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../client-version.ts'
import { beginGet, notModified, OWN_CACHE, readJson } from '../conditional-get.ts'
import { backendFailure, tagRequest } from '../fetch-error.ts'
import { BOT_CAPABILITIES_ROUTE, sharedBotCapabilities } from '../mexerica/bot-capabilities.ts'
import {
  holdForLegalConsent,
  LEGAL_CONSENT_REQUIRED,
  legalConsentRefusal,
} from '../mexerica/legal-consent-hold.ts'

import type { SignedIn } from '../account-request.ts'
import type { AccountContext } from '../auth-session.ts'

export function teamIdFromUrl(url?: string): string | undefined {
  if (!url) return undefined
  try {
    return /^\/teams\/([a-f0-9]{24})(?:\/|$)/.exec(new URL(url, 'https://nuphos.ai').pathname)?.[1]
  } catch {
    return undefined
  }
}

let accountSource: () => Promise<AccountContext> = requestContext

/** `nuphos agent`'s host reads the token through the CLI rather than the keychain. */
export function setTokenSource(source: () => Promise<string | null>) {
  accountSource = async () => ({ ...authSession.context(), token: await source() })
}

/** The signed-in account agent requests go out as; throws when signed out. */
export function agentAccount(): Promise<SignedIn> {
  return signedIn(accountSource)
}

/**
 * A backend refusal of an agent route. IPC hands the renderer only an error's
 * message, so the message carries the backend's {code, details} the way
 * `buildAtlasError` writes them, for `parseAtlasError` to recover. Without the
 * code the renderer cannot tell a dead session (`unauthorized`) from any other
 * failure, and keeps polling instead of signing out.
 */
export class AtlasHttpError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: unknown

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(buildAtlasError(message, code, details).message)
    this.name = 'AtlasHttpError'
    this.status = status
    this.code = code
    this.details = details
  }
}

/** The error of a refused request, with the server's own message and code when it sent them. */
export async function httpRefusal(response: Response): Promise<AtlasHttpError> {
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string; code?: string }
  } | null

  return new AtlasHttpError(
    body?.error?.message ?? `HTTP ${String(response.status)}`,
    response.status,
    body?.error?.code,
  )
}

export async function callJson<T>(
  method: string,
  route: string,
  body?: unknown,
  timeoutMs?: number,
  context?: SignedIn,
  cancel?: AbortSignal,
): Promise<T> {
  assertSafeRequestRoute(route)
  const account = context ?? (await agentAccount())
  const ask = () => request<T>(account, method, route, body, timeoutMs, cancel)

  return method === 'GET' && route === BOT_CAPABILITIES_ROUTE && !cancel
    ? sharedBotCapabilities(account.signal, ask)
    : ask()
}

async function request<T>(
  account: SignedIn,
  method: string,
  route: string,
  body?: unknown,
  timeoutMs?: number,
  cancel?: AbortSignal,
): Promise<T> {
  const asksConsent = accountSource === requestContext
  const refusal = asksConsent ? legalConsentRefusal(account, route) : null

  if (refusal !== null) throw new AtlasHttpError(refusal, 403, LEGAL_CONSENT_REQUIRED)
  const headers: Record<string, string> = {
    authorization: `Bearer ${account.token}`,
    [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    ...(CLIENT_VERSION_VALUE.startsWith('nuphos-desktop/') && {
      'x-atlas-workflow-repeat-check': '1',
    }),
    ...(asksConsent && LEGAL_CONSENT_SUPPORT),
  }
  const requestId = tagRequest(headers)
  const get = beginGet(account, method, route, headers)
  const signal = accountSignal(account, timeoutMs)
  const init: RequestInit = {
    method,
    headers,
    cache: OWN_CACHE,
    signal: cancel ? AbortSignal.any([signal, cancel]) : signal,
  }

  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  let res: Response

  try {
    res = await fetch(`${account.api}${route}`, init)
    stillCurrent(account)
  } catch (error) {
    throw backendFailure(accountFailure(account, error), route, requestId)
  }
  const unchanged = notModified(get, res)

  if (unchanged) return unchanged.value as T
  if (!res.ok) {
    let message = `HTTP ${String(res.status)}`
    let code: string | undefined
    let details: unknown

    try {
      const j = (await res.json()) as {
        error?: { message?: string; code?: string; details?: unknown }
      }

      if (j.error?.message) message = j.error.message
      if (j.error?.code) code = j.error.code
      if (j.error && 'details' in j.error) details = j.error.details
    } catch {
      // ignore
    }
    if (asksConsent && code === LEGAL_CONSENT_REQUIRED) holdForLegalConsent(account, message)
    throw new AtlasHttpError(message, res.status, code, details)
  }
  if (res.status === 204) return undefined as T
  let value: T

  try {
    value = await readJson<T>(get, res)
  } catch (error) {
    // Out of time halfway through the body reads as a plain abort; the signal says which it was.
    throw accountFailure(account, init.signal?.aborted ? init.signal.reason : error)
  }
  stillCurrent(account)

  return value
}

export function teamQuery(teamId?: string): string {
  return teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''
}
