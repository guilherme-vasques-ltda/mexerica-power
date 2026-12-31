// The conversation of one row, read when the person opens it, and always with the message that
// brought the row.
import { InboxError } from '../types'

import { asAccount } from './client'
import { excerptFor } from './excerpts'
import { channelOf, personOf } from './lookups'
import { memory } from './memory'
import { threadOf } from './read'
import { slackReady, slackThreads } from './store'
import { mentionedIds, plainText, timeOf, versionOf } from './text'

import type { InboxAccess, InboxContext, InboxDeps } from '../types'
import type { SlackThreadRow } from './store'

export const PAGE = 15
const CONTEXT_MS = 60_000

const contexts = memory<InboxContext>(CONTEXT_MS, 500)

export const forgetContexts = (accountId: string) => contexts.forget(`${accountId}:`)

/** The channel turned out to be shared: what is kept of the row says so at once. */
export const markShared = (accountId: string, ref: string) =>
  contexts.change(`${accountId}:${ref}:`, (kept) =>
    kept.target ? { ...kept, target: { ...kept.target, shared: true } } : kept,
  )

export type SlackMessage = {
  ts?: unknown
  thread_ts?: unknown
  text?: unknown
  user?: unknown
  username?: unknown
}

export async function repliesOf(
  account: InboxAccess,
  params: Record<string, string>,
  deps: InboxDeps,
) {
  const reply = await asAccount(account, 'conversations.replies', params, deps)

  return {
    messages: (Array.isArray(reply.messages) ? (reply.messages as SlackMessage[]) : []).slice(
      0,
      PAGE,
    ),
    more: reply.has_more === true,
  }
}

/**
 * A long thread's first page can end before the message that brought the row. It comes from the
 * excerpt still in memory, or from a second page starting at it, if Slack lets one be read now.
 */
async function laterPart(
  account: InboxAccess,
  row: SlackThreadRow,
  ref: string,
  deps: InboxDeps,
): Promise<SlackMessage[]> {
  const text = excerptFor(account.accountId, ref, row.lastTs, deps.now?.() ?? Date.now())

  if (text !== undefined) return [{ ts: row.lastTs, text, user: row.authorId }]
  const from = { oldest: row.lastTs, inclusive: 'true', limit: String(PAGE) }

  try {
    const params = { channel: row.channelId, ts: row.threadTs, ...from }

    return (await repliesOf(account, params, deps)).messages
  } catch (error) {
    if (!(error instanceof InboxError) || error.kind === 'auth') throw error

    return []
  }
}

async function entriesOf(account: InboxAccess, messages: SlackMessage[], deps: InboxDeps) {
  const texts = messages.map((message) => (typeof message.text === 'string' ? message.text : ''))
  const ids = new Set(
    messages.flatMap((message, at) => [
      ...(typeof message.user === 'string' ? [message.user] : []),
      ...mentionedIds(texts[at]!),
    ]),
  )
  const names = new Map(
    await Promise.all([...ids].map(async (id) => [id, await personOf(account, id, deps)] as const)),
  )

  return messages.flatMap((message, at) => {
    const version = typeof message.ts === 'string' ? versionOf(message.ts) : null

    if (version === null) return []
    const person =
      typeof message.user === 'string'
        ? names.get(message.user)?.name
        : typeof message.username === 'string'
          ? message.username
          : undefined

    return [
      {
        id: message.ts as string,
        ...(person && { person }),
        text: plainText(texts[at]!, (id) => names.get(id)?.display),
        at: timeOf(version),
      },
    ]
  })
}

export async function threadContext(
  account: InboxAccess,
  ref: string,
  deps: InboxDeps,
): Promise<InboxContext> {
  await slackReady()
  const { channelId, threadTs } = threadOf(ref)
  const row = await slackThreads().findOne({ accountId: account.accountId, channelId, threadTs })

  const channel = row ? await channelOf(account, channelId, deps) : null

  if (!row || !channel?.visible) throw new InboxError('access')
  const key = `${account.accountId}:${ref}:${row.version}`
  const now = deps.now?.() ?? Date.now()
  const kept = contexts.get(key, now)

  if (kept) return kept
  const params = { channel: channelId, ts: threadTs, limit: String(PAGE) }
  const first = await repliesOf(account, params, deps)
  const messages = [...first.messages]
  const seen = new Set(messages.map((message) => message.ts))

  // Absent with nothing more to read means it was deleted: its excerpt is not shown then.
  if (first.more && !seen.has(row.lastTs)) {
    const later = await laterPart(account, row, ref, deps)

    messages.push(...later.filter((message) => !seen.has(message.ts)))
  }
  const entries = await entriesOf(account, messages, deps)
  // The first message is the one that started the thread.
  const person = entries[0]?.person
  const target = {
    place: channel.name ? `#${channel.name}` : '',
    ...(person && { person }),
    shared: channel.external,
  }
  const context = { entries, partial: first.more, target }

  contexts.set(key, context, now)

  return context
}
