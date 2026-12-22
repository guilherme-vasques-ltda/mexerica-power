// Before a Bot answers a mail thread on its own, the received message must name one clear
// destination. The owner's direct messages are not automation and do not come through here.
import { AppError } from '@/lib/errors'

import { verifyReplySourceHeaders } from './gmail-policy'
import { mailRecord } from './mail-budget'

import type { Request } from './composio-connections'
import type { MailHeader } from './mail-addresses'

const GMAIL_THREAD_TOOL = 'GMAIL_FETCH_MESSAGE_BY_THREAD_ID'

const THREAD_REPLY_TOOLS = new Set([
  'GMAIL_REPLY_TO_THREAD',
  'GMAIL_CREATE_EMAIL_DRAFT',
  'GMAIL_UPDATE_DRAFT',
])
const MAX_PAGES = 5

export type ReplyTarget = { threadId: string; recipient?: string; userId?: string }

/** Reads one page of a thread: Gmail's `messages` and, when there is more, `nextPageToken`. */
export type ReadThread = (target: ReplyTarget, pageToken?: string) => Promise<unknown>

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

/** The thread a Gmail tool call answers, or null when it starts a new message. */
export function gmailReplyTarget(tool: string, args: Record<string, unknown>): ReplyTarget | null {
  const threadId = THREAD_REPLY_TOOLS.has(tool) ? text(args.thread_id) : undefined

  return threadId
    ? { threadId, recipient: text(args.recipient_email), userId: text(args.user_id) }
    : null
}

const threadReadArguments = (target: ReplyTarget, pageToken?: string) => ({
  thread_id: target.threadId,
  ...(target.userId ? { user_id: target.userId } : {}),
  ...(pageToken ? { page_token: pageToken } : {}),
})

type ComposioAnswer = { successful?: boolean; data?: unknown }

/** Reads a thread through a Mexerica Plugins connection, given how to run one of its tools. */
export const composioThreadRead =
  (run: (tool: string, args: Record<string, unknown>) => Promise<ComposioAnswer>): ReadThread =>
  async (target, pageToken) => {
    const result = await run(GMAIL_THREAD_TOOL, threadReadArguments(target, pageToken))

    return result.successful === true ? result.data : null
  }

export const composioThreadReader = (
  request: Request,
  connection: { composioAccountId: string; composioUserId: string },
) =>
  composioThreadRead((tool, args) =>
    request<ComposioAnswer>('POST', `/tools/execute/${tool}`, {
      connected_account_id: connection.composioAccountId,
      user_id: connection.composioUserId,
      arguments: args,
    }),
  )

/** Reads a thread from Gmail itself, with the owner's own token: headers only, never the body. */
const gmailThreadReader =
  (token: string): ReadThread =>
  async ({ threadId }) => {
    if (!/^[A-Za-z0-9_-]+$/u.test(threadId)) return null
    const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}`)

    url.searchParams.set('format', 'metadata')
    for (const header of ['From', 'Reply-To', 'To', 'Cc', 'List-Post']) {
      url.searchParams.append('metadataHeaders', header)
    }
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })

    return res.ok ? ((await res.json()) as unknown) : null
  }

function readHeaders(message: Record<string, unknown>): MailHeader[] {
  const payload = mailRecord(message.payload) ? message.payload : message
  const headers = Array.isArray(payload.headers) ? (payload.headers as unknown[]) : []

  return headers.flatMap((header) =>
    mailRecord(header) && typeof header.name === 'string' && typeof header.value === 'string'
      ? [{ name: header.name, value: header.value }]
      : [],
  )
}

function receivedAt(message: Record<string, unknown>): number {
  const internal = Number(message.internalDate)

  return Number.isFinite(internal) && internal > 0
    ? internal
    : Date.parse(text(message.messageTimestamp) ?? '')
}

const sentByOwner = (message: Record<string, unknown>) =>
  Array.isArray(message.labelIds) &&
  message.labelIds.some((label) => label === 'SENT' || label === 'DRAFT')

async function threadMessages(target: ReplyTarget, readThread: ReadThread) {
  const messages: Record<string, unknown>[] = []
  let pageToken: string | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    const data = await readThread(target, pageToken).catch(() => null)

    if (!mailRecord(data) || !Array.isArray(data.messages)) return null
    messages.push(...(data.messages as unknown[]).filter(mailRecord))
    pageToken = text(data.nextPageToken)
    if (!pageToken) return messages.length > 0 ? messages : null
  }

  return null
}

const ASK_OWNER =
  'Do not retry and do not send it another way. Tell the owner, and ask them to reply from their mail app or to choose the address in a direct chat with you.'

export async function assertGmailReplySource(params: {
  target: ReplyTarget
  readThread: ReadThread
  /** Only when this caller may already read the mail. */
  showAddresses: boolean
}): Promise<void> {
  const { target, readThread, showAddresses } = params
  const messages = await threadMessages(target, readThread)

  if (!messages) {
    throw new AppError(
      409,
      'reply_source_unverified',
      `The message being answered could not be checked, so it was not answered automatically. ${ASK_OWNER}`,
    )
  }
  const received = messages.filter((message) => !sentByOwner(message))
  const newest = Math.max(...received.map(receivedAt).filter((at) => !Number.isNaN(at)))

  for (const message of received) {
    const at = receivedAt(message)

    if (at < newest) continue
    const check = verifyReplySourceHeaders(readHeaders(message), target.recipient)

    if (check.ok) continue
    const addresses =
      showAddresses && check.from && check.replyTo
        ? ` Sender: ${check.from}. Reply address: ${check.replyTo}.`
        : ''

    throw new AppError(
      409,
      check.problem,
      `${
        check.problem === 'reply_to_mismatch'
          ? 'The sender and the reply address of this message differ'
          : 'This message does not name one clear reply address'
      }, so it was not answered automatically.${addresses} ${ASK_OWNER}`,
    )
  }
}

/** The same check for a send made with the owner's Google token into an existing thread. */
export async function assertDirectGmailReply(
  token: string,
  send: { threadId?: string; to?: string; rawMime?: string },
): Promise<void> {
  if (!send.threadId) return
  await assertGmailReplySource({
    target: { threadId: send.threadId, recipient: send.rawMime ? undefined : send.to },
    showAddresses: true,
    readThread: gmailThreadReader(token),
  })
}
