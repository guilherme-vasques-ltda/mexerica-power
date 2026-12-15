// Composio for the Gmail review (MEP-805): reads the account, its own profile and
// the send tool's exact version and schema, with no cache, and sends one request
// whose bytes were fingerprinted before. Nothing here retries a send.
import { composioPostOnce, composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'
import { executeComposioTool } from '@/lib/personal-credentials/composio'

import { digestOf } from './approval-edit'

import type { LocalState, RemoteState } from './gmail-review-snapshot'

export const SEND_TOOL = 'GMAIL_SEND_EMAIL'
const PROFILE_TOOL = 'GMAIL_GET_PROFILE'
const REQUIRED_FIELDS = ['recipient_email', 'subject', 'body'] as const
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

/** The account or the action is no longer the one the proposal was checked against. */
export class ReviewChanged extends Error {
  constructor(readonly reason: string) {
    super(reason)
    this.name = 'ReviewChanged'
  }
}

/** A check could not be made, so nothing may be sent. */
export class ReviewUnavailable extends Error {
  constructor(readonly reason: string) {
    super(reason)
    this.name = 'ReviewUnavailable'
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The schema takes recipient_email, subject and body as text, and requires nothing else. */
function takesPlainMail(input: Record<string, unknown>): boolean {
  const { properties } = input

  if (!isRecord(properties)) return false
  const text = (field: string) => {
    const property = properties[field]

    return isRecord(property) && (!('type' in property) || property.type === 'string')
  }
  const required = input.required ?? []

  return (
    REQUIRED_FIELDS.every(text) &&
    Array.isArray(required) &&
    required.every((name) => (REQUIRED_FIELDS as readonly unknown[]).includes(name))
  )
}

/**
 * The send tool, only when Composio names a concrete version and a schema that takes
 * recipient_email, subject and body as text and requires nothing else. Null otherwise:
 * this review never sends through `latest` or a tool it cannot describe.
 */
export function readSendTool(meta: unknown): RemoteState['tool'] | null {
  if (!isRecord(meta) || meta.slug !== SEND_TOOL) return null
  const toolkit = isRecord(meta.toolkit) ? meta.toolkit.slug : undefined
  const { version } = meta
  const input = meta.input_parameters

  if (toolkit !== 'gmail' || typeof version !== 'string') return null
  if (!VERSION.test(version) || version.toLowerCase() === 'latest') return null
  if (!isRecord(input) || !takesPlainMail(input)) return null
  let schemaHash: string

  try {
    schemaHash = digestOf(input)
  } catch {
    return null
  }

  return {
    slug: SEND_TOOL,
    toolkit,
    version,
    schemaHash,
    plainTextFlag: 'is_html' in (input.properties as Record<string, unknown>),
  }
}

/** A refusal (4xx other than 429) means the account or tool changed; anything else is unavailable. */
function classify(error: unknown, what: string): Error {
  if (error instanceof ReviewChanged || error instanceof ReviewUnavailable) return error
  if (error instanceof AppError && error.status >= 400 && error.status < 500) {
    return error.status === 429
      ? new ReviewUnavailable(`${what}_rate_limited`)
      : new ReviewChanged(`${what}_refused`)
  }

  return new ReviewUnavailable(`${what}_unavailable`)
}

async function read<T>(what: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw classify(error, what)
  }
}

export type RemoteReads = {
  account: (id: string) => Promise<unknown>
  profile: (local: LocalState) => Promise<{ successful: boolean; data: unknown }>
  tool: () => Promise<unknown>
}

export const liveRemoteReads: RemoteReads = {
  account: (id) => composioRequest('GET', `/connected_accounts/${encodeURIComponent(id)}`),
  profile: (local) =>
    executeComposioTool({
      tool: PROFILE_TOOL,
      connectedAccountId: local.composioAccountId,
      composioUserId: local.composioUserId,
      arguments: {},
    }),
  tool: () => composioRequest('GET', `/tools/${SEND_TOOL}`),
}

/** What Composio says now about the account and the send tool, read fresh each time. */
export async function readRemoteState(
  local: LocalState,
  reads: RemoteReads = liveRemoteReads,
): Promise<RemoteState> {
  const account = await read('account', () => reads.account(local.composioAccountId))
  const profile = await read('profile', () => reads.profile(local))
  const meta = await read('tool', reads.tool)

  if (!isRecord(account) || typeof account.status !== 'string') {
    throw new ReviewUnavailable('account_unreadable')
  }
  if (!profile.successful) throw new ReviewUnavailable('profile_unavailable')
  const email = isRecord(profile.data) ? profile.data.emailAddress : undefined
  const tool = readSendTool(meta)

  if (!tool) throw new ReviewChanged('tool_incompatible')

  return {
    accountStatus: account.status,
    accountUserId: typeof account.user_id === 'string' ? account.user_id : null,
    accountToolkit:
      isRecord(account.toolkit) && typeof account.toolkit.slug === 'string'
        ? account.toolkit.slug
        : null,
    verifiedLogin: typeof email === 'string' ? email : '',
    tool,
  }
}

export type SendOutcome = 'sent' | 'refused' | 'unknown'

const GMAIL_ID = /^[A-Za-z0-9_-]{6,128}$/u

/**
 * Gmail's own receipt for messages.send: the new message's id and thread, and, when
 * labels come back, SENT among them and never DRAFT, which only a draft carries. The pinned tool answers it under `data`, or
 * under `data.response_data`; anything less is not proof the message went out.
 */
function gmailReceipt(data: unknown): boolean {
  const inner = isRecord(data) && isRecord(data.response_data) ? data.response_data : data

  if (!isRecord(inner)) return false
  const { id, threadId, labelIds } = inner

  return (
    typeof id === 'string' &&
    GMAIL_ID.test(id) &&
    typeof threadId === 'string' &&
    GMAIL_ID.test(threadId) &&
    (labelIds === undefined ||
      (Array.isArray(labelIds) && labelIds.includes('SENT') && !labelIds.includes('DRAFT')))
  )
}

/**
 * Sends the fingerprinted bytes once. Only a success carrying Gmail's receipt is `sent`; a
 * refusal before execution is `refused`; a timeout, a lost or unreadable answer,
 * a gateway error or a reported failure is `unknown`, since the mail may have gone.
 */
export async function sendOnce(
  body: string,
  timeoutMs: number,
  post: typeof composioPostOnce = composioPostOnce,
): Promise<SendOutcome> {
  let result: Awaited<ReturnType<typeof composioPostOnce>>

  try {
    result = await post(`/tools/execute/${SEND_TOOL}`, body, timeoutMs)
  } catch {
    return 'unknown'
  }
  const { status, json } = result

  if (status >= 200 && status < 300) {
    return isRecord(json) &&
      json.successful === true &&
      (json.error ?? null) === null &&
      gmailReceipt(json.data)
      ? 'sent'
      : 'unknown'
  }

  return status >= 400 && status < 500 && status !== 408 ? 'refused' : 'unknown'
}
