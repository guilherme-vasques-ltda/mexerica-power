// What Slack delivers. One delivery per message serves the whole workspace, so every linked
// account it concerns is found here: the ones it mentions and the ones following its thread.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'

import { inboxAccounts } from '../store'
import { markReconnect, withAccess } from '../tokens'

import { applyMessage, readMessage } from './apply'
import { forgetContexts } from './context'
import { changeExcerpt } from './excerpts'
import { channelOf, sharedWith } from './lookups'
import { memory } from './memory'
import { addGap, markBroken } from './recovery-store'
import { removeMessage, slackReady, slackThreads, threadsWith } from './store'
import { mentionedIds } from './text'

import type { InboxAccountRow } from '../store'
import type { InboxDeps } from '../types'
import type { Message } from './apply'

export type SlackEnvelope = {
  type?: unknown
  challenge?: unknown
  team_id?: unknown
  event_id?: unknown
  event_time?: unknown
  minute_rate_limited?: unknown
  is_ext_shared_channel?: unknown
  authorizations?: unknown
  event?: {
    type?: unknown
    subtype?: unknown
    channel?: unknown
    channel_type?: unknown
    user?: unknown
    bot_id?: unknown
    text?: unknown
    ts?: unknown
    thread_ts?: unknown
    deleted_ts?: unknown
    message?: { ts?: unknown; text?: unknown; subtype?: unknown }
    tokens?: { oauth?: unknown }
  }
}

/** Deliveries already handled, by workspace and event id. */
const handled = memory<true>(60 * 60_000, 10_000)

type Delivery = Message & {
  workspaceId: string
  /** Workspaces Slack delivered this for. */
  delivered: Set<string>
  shared: boolean
}

const string = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

function deliveryOf(envelope: SlackEnvelope): Delivery | null {
  const event = envelope.event
  const workspaceId = string(envelope.team_id)
  const channelId = string(event?.channel)

  if (!event || event.type !== 'message' || event.channel_type !== 'channel') return null
  const message = workspaceId && channelId ? readMessage(event, channelId) : null

  if (!workspaceId || !message) return null

  return {
    ...message,
    workspaceId,
    delivered: new Set(deliveredTo(envelope)),
    shared: envelope.is_ext_shared_channel === true,
  }
}

/** An edit or a deletion: only what was kept of the message changes, never what is news. */
async function handleRevision(envelope: SlackEnvelope, now: number): Promise<boolean> {
  const event = envelope.event
  const subtype = string(event?.subtype)

  if (subtype !== 'message_changed' && subtype !== 'message_deleted') return false
  const channelId = string(event?.channel)
  // A thread's first message deleted under its replies comes as a change into a tombstone.
  const gone = subtype === 'message_deleted' || event?.message?.subtype === 'tombstone'
  const ts = string(subtype === 'message_deleted' ? event?.deleted_ts : event?.message?.ts)

  if (event?.channel_type !== 'channel' || !channelId || !ts) return true
  const text = gone ? undefined : (string(event.message?.text) ?? '')

  for (const row of await threadsWith(channelId, ts)) {
    changeExcerpt(row.accountId, `${channelId}:${row.threadTs}`, ts, text, now)
    forgetContexts(row.accountId)
  }
  if (gone) await removeMessage(channelId, ts)

  return true
}

/**
 * In a Slack Connect channel the account can belong to another workspace than the delivery. It
 * counts only when its own token sees this channel as shared by both. `unknown` when that could
 * not be asked now.
 */
async function reaches(account: InboxAccountRow, message: Delivery, deps: InboxDeps) {
  if (message.delivered.has(account.workspaceId)) return 'yes'
  if (!message.shared) return 'no'
  try {
    const { value } = await withAccess(account._id, deps, (access) =>
      channelOf(access, message.channelId, deps),
    )

    return sharedWith(value, account.workspaceId, message.workspaceId) ? 'yes' : 'no'
  } catch (error) {
    logError('mexerica.personal_inbox.slack.connect_check', error)

    return 'unknown'
  }
}

async function handleMessage(message: Delivery, deps: InboxDeps): Promise<void> {
  const { channelId, threadTs, mentioned } = message
  const followers = message.bot
    ? []
    : await slackThreads().find({ channelId, threadTs, following: true }).toArray()

  if (mentioned.length === 0 && followers.length === 0) return
  const accounts = await inboxAccounts()
    .find({
      source: 'slack',
      status: 'active',
      $or: [
        { externalUserId: { $in: mentioned } },
        { _id: { $in: followers.map((row) => new ObjectId(row.accountId)) } },
      ],
    })
    .toArray()
  const now = deps.now?.() ?? Date.now()

  for (const account of accounts) {
    // What the person wrote is nothing waiting on them.
    if (account.externalUserId === message.authorId) continue
    const reached = await reaches(account, message, deps)

    if (reached === 'no') continue
    const followed = followers.some((row) => row.accountId === account._id.toHexString())
    const heldFrom = reached === 'unknown' ? message.workspaceId : undefined

    await applyMessage(account, message, followed, now, heldFrom)
  }
}

/** Slack's ids of the workspaces a delivery was made for. */
const deliveredTo = (envelope: SlackEnvelope) => [
  ...new Set(
    [
      string(envelope.team_id),
      ...(Array.isArray(envelope.authorizations) ? envelope.authorizations : []).map((each) =>
        string((each as { team_id?: unknown }).team_id),
      ),
    ].filter((id) => id !== undefined),
  ),
]

/** The accounts of these workspaces and, in a shared channel, whoever else the message concerns. */
async function concerned(envelope: SlackEnvelope): Promise<string[]> {
  const event = envelope.event
  const channelId = string(event?.channel)
  const threadTs = string(event?.thread_ts) ?? string(event?.ts)
  const others = []

  if (envelope.is_ext_shared_channel === true && channelId && threadTs) {
    const followers = await slackThreads().find({ channelId, threadTs, following: true }).toArray()

    others.push(
      { externalUserId: { $in: mentionedIds(string(event?.text) ?? '') } },
      { _id: { $in: followers.map((row) => new ObjectId(row.accountId)) } },
    )
  }
  const accounts = await inboxAccounts()
    .find({ source: 'slack', $or: [{ workspaceId: { $in: deliveredTo(envelope) } }, ...others] })
    .toArray()

  return accounts.map((account) => account._id.toHexString())
}

/** What could not be handled here is read back later like any other silence. */
async function missed(envelope: SlackEnvelope, now: number): Promise<void> {
  const at = typeof envelope.event_time === 'number' ? envelope.event_time * 1000 : now

  await addGap(await concerned(envelope), {
    from: new Date(at - 1000),
    to: new Date(Math.max(now, at + 1000)),
  })
}

/** Slack stopped delivering for a while, from the minute it says. */
async function dropped(envelope: SlackEnvelope, now: number): Promise<void> {
  const minute = envelope.minute_rate_limited
  const from = typeof minute === 'number' ? minute * 1000 : now - 60_000

  // Slack may drop more until that minute is over: read only after it, with some slack.
  await addGap(await concerned(envelope), {
    from: new Date(from),
    to: new Date(Math.max(now, from + 90_000)),
  })
}

/** The person took the authorization back, or the app left their workspace. */
async function handleEnded(envelope: SlackEnvelope): Promise<void> {
  const workspaceId = string(envelope.team_id)
  const users = envelope.event?.tokens?.oauth
  const all = envelope.event?.type === 'app_uninstalled'

  if (!workspaceId || (!all && !Array.isArray(users))) return
  const at = typeof envelope.event_time === 'number' ? envelope.event_time : Date.now() / 1000
  const accounts = await inboxAccounts()
    .find({
      source: 'slack',
      workspaceId,
      status: 'active',
      // An authorization given after this happened is not the one it ended.
      updatedAt: { $lt: new Date((at + 1) * 1000) },
      ...(!all && { externalUserId: { $in: users as string[] } }),
    })
    .toArray()

  for (const account of accounts) await markReconnect(account)
  await markBroken(accounts.map((account) => account._id.toHexString()))
}

export async function handleSlackDelivery(
  envelope: SlackEnvelope,
  deps: InboxDeps = {},
): Promise<void> {
  const type = envelope.event?.type
  const eventId = string(envelope.event_id)
  const key = eventId && `${String(envelope.team_id)}:${eventId}`
  const now = deps.now?.() ?? Date.now()

  if (key) {
    if (handled.get(key, now)) return
    handled.set(key, true, now)
  }
  try {
    await slackReady()
    if (envelope.type === 'app_rate_limited') return await dropped(envelope, now)
    if (type === 'tokens_revoked' || type === 'app_uninstalled') return await handleEnded(envelope)
    if (type === 'message' && (await handleRevision(envelope, now))) return
    const message = deliveryOf(envelope)

    if (message) await handleMessage(message, deps)
  } catch (error) {
    // Left to be handled again if Slack delivers it again.
    if (key) handled.delete(key)
    await missed(envelope, now).catch(() => undefined)
    throw error
  }
}
