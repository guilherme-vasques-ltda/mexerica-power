// The calls to Slack's Web API with the person's own token. No error carries what Slack sent.
import { InboxError } from '../types'

import { personReads, slackAskedToWait, waitOf } from './pace'
import { noteProof } from './recovery-store'

import type { InboxAccess, InboxDeps } from '../types'

const API = 'https://slack.com/api'
const TIMEOUT_MS = 10_000
const DEFAULT_RETRY_S = 60
const MAX_RETRY_S = 15 * 60

const AUTH_ERRORS = new Set([
  'account_inactive',
  'invalid_auth',
  'missing_scope',
  'not_authed',
  'token_expired',
  'token_revoked',
])
const ACCESS_ERRORS = new Set([
  'channel_not_found',
  'message_not_found',
  'not_in_channel',
  'thread_not_found',
  'user_not_found',
  'user_not_visible',
])

export type SlackReply = Record<string, unknown>

export async function slackRequest(
  method: string,
  params: Record<string, string>,
  deps: InboxDeps,
  token?: string,
): Promise<SlackReply> {
  const send = deps.fetch ?? fetch
  let response: Response
  let body: SlackReply

  try {
    response = await send(`${API}/${method}`, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: new URLSearchParams(params).toString(),
    })
    body = response.status === 429 ? {} : ((await response.json()) as SlackReply)
  } catch {
    throw new InboxError('failed')
  }
  if (response.status === 429 || body.error === 'ratelimited') {
    const asked = Number(response.headers.get('retry-after') ?? '')
    const seconds = Number.isFinite(asked) && asked > 0 ? asked : DEFAULT_RETRY_S

    throw new InboxError(
      'rate_limited',
      (deps.now?.() ?? Date.now()) + Math.min(seconds, MAX_RETRY_S) * 1000,
    )
  }
  if (response.ok && body.ok === true) return body
  const error = typeof body.error === 'string' ? body.error : ''

  if (AUTH_ERRORS.has(error)) throw new InboxError('auth')
  throw new InboxError(ACCESS_ERRORS.has(error) ? 'access' : 'failed')
}

/** One call as the account, which waits out what Slack last asked of its workspace. */
export async function asAccount(
  account: InboxAccess,
  method: string,
  params: Record<string, string>,
  deps: InboxDeps,
): Promise<SlackReply> {
  const { workspaceId, accountId } = account
  const person = deps.background !== true
  const now = deps.now?.() ?? Date.now()
  const until = await waitOf(workspaceId, method, person, now)

  if (until !== undefined) throw new InboxError('rate_limited', until)
  if (person) await personReads(workspaceId, method, now)
  try {
    const reply = await slackRequest(method, params, deps, account.accessToken)

    await noteProof(accountId, now)

    return reply
  } catch (error) {
    if (error instanceof InboxError && error.retryAt) {
      await slackAskedToWait(workspaceId, method, error.retryAt, person, now)
    }
    throw error
  }
}
