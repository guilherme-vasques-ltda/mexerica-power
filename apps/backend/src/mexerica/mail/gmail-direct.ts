// One request to Gmail's own API with the person's own sign-in. No other service is in between.
import { defaultFetch } from '../google-calendar/google-http'

import type { GoogleFetch } from '../google-calendar/google-http'
import type { GmailAnswer, GmailRequest } from './gmail-connection'
import type { MailAccess } from './contract'

export const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me'

const TOO_FAST = [
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'quotaExceeded',
  'dailyLimitExceeded',
]

/** What the person has to have allowed. Any change that is not a send counts as organizing. */
export const accessFor = ({ method, path }: GmailRequest): MailAccess => {
  if (method === 'GET') return 'read'

  return path === '/messages/send' ? 'send' : 'organize'
}

export async function askGmail(
  accessToken: string,
  { method, path, query, body }: GmailRequest,
  timeoutMs: number,
  signal: AbortSignal,
  fetchImpl: GoogleFetch = defaultFetch,
): Promise<GmailAnswer> {
  const search = query ? `?${new URLSearchParams(query).toString()}` : ''
  const response = await fetchImpl(`${GMAIL_API}${path}${search}`, {
    method,
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), signal]),
  })
  const data = (await response.json().catch(() => undefined)) as
    { error?: { errors?: { reason?: string }[] } } | undefined
  const reason = data?.error?.errors?.[0]?.reason
  // Google also says "too fast" with a 403.
  const status = response.status === 403 && TOO_FAST.includes(reason ?? '') ? 429 : response.status

  return { status, refusal: status, data }
}
