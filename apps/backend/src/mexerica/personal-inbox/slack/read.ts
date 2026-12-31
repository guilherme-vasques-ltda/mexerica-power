// The rows of one account and the conversation of one of them. The account's own token confirms
// the channel before anything of it is shown.
import { InboxError } from '../types'

import { asAccount } from './client'
import { excerptFor } from './excerpts'
import { channelOf, permalinkOf, personOf } from './lookups'
import { memory } from './memory'
import { slackReady, slackThreads } from './store'
import { excerptOf, mentionedIds, plainText, timeOf, versionOf } from './text'

import type { InboxAccess, InboxContext, InboxDeps, InboxListing, InboxSourceItem } from '../types'
import type { SlackThreadRow } from './store'
import type { SlackChannel } from './lookups'

const ROWS = 50
const PAGE = 15
const CONTEXT_MS = 60_000

const contexts = memory<InboxContext>(CONTEXT_MS, 500)

export const forgetContexts = (accountId: string) => contexts.forget(`${accountId}:`)

export const refOf = (row: Pick<SlackThreadRow, 'channelId' | 'threadTs'>) =>
  `${row.channelId}:${row.threadTs}`

export function threadOf(ref: string): { channelId: string; threadTs: string } {
  const [channelId, threadTs, extra] = ref.split(':')

  if (!channelId || !threadTs || extra !== undefined) throw new InboxError('access')

  return { channelId, threadTs }
}

async function displayNames(account: InboxAccess, ids: string[], deps: InboxDeps) {
  const names = new Map(
    await Promise.all(ids.map(async (id) => [id, await personOf(account, id, deps)] as const)),
  )

  return (id: string) => names.get(id)?.display
}

async function itemOf(
  account: InboxAccess,
  row: SlackThreadRow,
  channel: Extract<SlackChannel, { visible: true }>,
  deps: InboxDeps,
): Promise<InboxSourceItem> {
  const person = row.authorId ? await personOf(account, row.authorId, deps) : undefined
  const place = channel.name ? `#${channel.name}` : ''
  const kept = excerptFor(account.accountId, refOf(row), row.lastTs, deps.now?.() ?? Date.now())
  const excerpt = kept && excerptOf(kept, await displayNames(account, mentionedIds(kept), deps))

  return {
    ref: refOf(row),
    reasons: [...(row.mentioned ? ['mention'] : []), ...(row.following ? ['following'] : [])],
    title: excerpt || place,
    place: excerpt ? place : '',
    ...(person?.name && { person: person.name }),
    at: timeOf(row.version),
    version: row.version,
    url: await permalinkOf(account, row.channelId, row.lastTs, deps),
    following: row.following,
  }
}

export async function listThreads(account: InboxAccess, deps: InboxDeps): Promise<InboxListing> {
  await slackReady()
  const found = await slackThreads()
    .find({ accountId: account.accountId, version: { $gt: 0 } })
    .sort({ version: -1 })
    .limit(ROWS + 1)
    .toArray()
  const rows = found.slice(0, ROWS)
  const channels = new Map<string, SlackChannel>()
  const failures: InboxError[] = []

  await Promise.all(
    [...new Set(rows.map((row) => row.channelId))].map(async (channelId) => {
      try {
        channels.set(channelId, await channelOf(account, channelId, deps))
      } catch (error) {
        if (!(error instanceof InboxError) || error.kind === 'auth') throw error
        failures.push(error)
      }
    }),
  )
  const items = await Promise.all(
    rows.flatMap((row) => {
      const channel = channels.get(row.channelId)

      return channel?.visible ? [itemOf(account, row, channel, deps)] : []
    }),
  )
  const limited = failures.find((failure) => failure.kind === 'rate_limited')
  const failure = limited ?? failures[0]

  if (failure && channels.size === 0) throw failure

  return {
    items,
    coverage: failure || found.length > ROWS ? 'partial' : 'complete',
    ...(failure
      ? { reason: limited ? ('rate_limited' as const) : ('unreachable' as const) }
      : found.length > ROWS && { reason: 'limit' as const }),
    ...(limited?.retryAt && { retryAt: new Date(limited.retryAt).toISOString() }),
  }
}

type Message = { ts?: unknown; text?: unknown; user?: unknown; username?: unknown }

export async function threadContext(
  account: InboxAccess,
  ref: string,
  deps: InboxDeps,
): Promise<InboxContext> {
  await slackReady()
  const { channelId, threadTs } = threadOf(ref)
  const row = await slackThreads().findOne({ accountId: account.accountId, channelId, threadTs })

  if (!row || !(await channelOf(account, channelId, deps)).visible) throw new InboxError('access')
  const key = `${account.accountId}:${ref}:${row.version}`
  const now = deps.now?.() ?? Date.now()
  const kept = contexts.get(key, now)

  if (kept) return kept
  const params = { channel: channelId, ts: threadTs, limit: String(PAGE) }
  const reply = await asAccount(account, 'conversations.replies', params, deps)
  const messages = (Array.isArray(reply.messages) ? (reply.messages as Message[]) : []).slice(
    0,
    PAGE,
  )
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
  const context = {
    entries: messages.flatMap((message, at) => {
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
    }),
    partial: reply.has_more === true,
  }

  contexts.set(key, context, now)

  return context
}
