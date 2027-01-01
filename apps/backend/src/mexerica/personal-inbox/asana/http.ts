// The one HTTP door to Asana: a fixed host, a timeout, no redirects. Nothing Asana says goes into
// an error, so no outside content reaches a log or a screen through one.
import { InboxError } from '../types'

import type { InboxDeps } from '../types'

export const ASANA = 'https://app.asana.com'
const TIMEOUT_MS = 10_000
const DEFAULT_RETRY_S = 60
/** However long Asana asks to wait, the account is tried again within the hour. */
const MAX_RETRY_S = 60 * 60

export const retryAt = (response: Response, now: number) => {
  const seconds = Number(response.headers.get('retry-after'))

  const wait = Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_RETRY_S

  return now + Math.min(wait, MAX_RETRY_S) * 1000
}

const failureOf = (status: number) => {
  if (status === 401) return 'auth'

  return status === 403 || status === 404 ? 'access' : 'failed'
}

/** The answer of one request, or `InboxError`. */
export async function ask(path: string, init: RequestInit, deps: InboxDeps): Promise<Response> {
  const url = new URL(path, ASANA)

  if (url.origin !== ASANA) throw new InboxError('failed')
  const send = deps.fetch ?? ((target: string, each: RequestInit) => fetch(target, each))

  return send(url.toString(), {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {
    throw new InboxError('failed')
  })
}

export const bodyOf = async (response: Response): Promise<Record<string, unknown>> => {
  const body: unknown = await response.json().catch(() => null)

  if (typeof body !== 'object' || body === null) throw new InboxError('failed')

  return body as Record<string, unknown>
}

export async function read(path: string, accessToken: string, deps: InboxDeps) {
  const response = await ask(
    path,
    { headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' } },
    deps,
  )

  if (response.status === 429) {
    throw new InboxError('rate_limited', retryAt(response, deps.now?.() ?? Date.now()))
  }
  if (!response.ok) throw new InboxError(failureOf(response.status))

  return bodyOf(response)
}
