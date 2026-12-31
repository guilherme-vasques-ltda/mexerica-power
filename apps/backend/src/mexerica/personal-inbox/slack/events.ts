// What Slack delivers. One delivery per message serves the whole workspace, so every linked
// account it concerns is found here: the ones it mentions and the ones following its thread.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'

import { inboxAccounts } from '../store'
import { markReconnect, withAccess } from '../tokens'

import { keepExcerpt } from './excerpts'
import { channelOf } from './lookups'
import { memory } from './memory'
import { recordActivity, slackReady, slackThreads } from './store'
import { mentionedIds, versionOf } from './text'

import type { InboxAccountRow } from '../store'
import type { InboxDeps } from '../types'

export type SlackEnvelope = {
  type?: unknown
  challenge?: unknown
  team_id?: unknown
  event_id?: unknown
  event_time?: unknown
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
    tokens?: { oauth?: unknown }
  }
}

/** Kinds of message a person writes or reads as new; edits, deletions and notices are not. */
const MESSAGES = new Set(['bot_message', 'file_share', 'me_message', 'thread_broadcast'])

/** Deliveries already handled, by workspace and event id. */
const handled = memory<true>(60 * 60_000, 10_000)

type Message = {
  workspaceId: string
  /** Workspaces Slack delivered this for. */
  delivered: Set<string>
  shared: boolean
  channelId: string
  threadTs: string
  ts: string
  version: number
  authorId?: string
  bot: boolean
  text: string
  mentioned: string[]
}

const string = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

function messageOf(envelope: SlackEnvelope): Message | null {
  const event = envelope.event
  const workspaceId = string(envelope.team_id)
  const channelId = string(event?.channel)
  const ts = string(event?.ts)
  const version = ts ? versionOf(ts) : null
  const subtype = string(event?.subtype)

  if (!event || event.type !== 'message' || event.channel_type !== 'channel') return null
  if (subtype !== undefined && !MESSAGES.has(subtype)) return null
  if (!workspaceId || !channelId || !ts || version === null) return null
  const text = string(event.text) ?? ''
  const authorizations = Array.isArray(envelope.authorizations) ? envelope.authorizations : []

  return {
    workspaceId,
    delivered: new Set([
      workspaceId,
      ...authorizations.flatMap((each) => string((each as { team_id?: unknown }).team_id) ?? []),
    ]),
    shared: envelope.is_ext_shared_channel === true,
    channelId,
    threadTs: string(event.thread_ts) ?? ts,
    ts,
    version,
    authorId: string(event.user),
    bot: subtype === 'bot_message' || event.bot_id !== undefined,
    text,
    mentioned: mentionedIds(text),
  }
}

/**
 * In a Slack Connect channel the account can belong to another workspace than the delivery. It
 * counts only when its own token sees this channel as shared by both.
 */
async function reaches(account: InboxAccountRow, message: Message, deps: InboxDeps) {
  if (message.delivered.has(account.workspaceId)) return true
  if (!message.shared) return false
  try {
    const { value } = await withAccess(account._id, deps, (access) =>
      channelOf(access, message.channelId, deps),
    )

    return (
      value.visible &&
      value.sharedTeamIds.includes(account.workspaceId) &&
      value.sharedTeamIds.includes(message.workspaceId)
    )
  } catch (error) {
    logError('mexerica.personal_inbox.slack.connect_check', error)

    return false
  }
}

async function handleMessage(message: Message, deps: InboxDeps): Promise<void> {
  const { channelId, threadTs, ts, version, authorId, mentioned } = message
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
    if (account.externalUserId === authorId) continue
    if (!(await reaches(account, message, deps))) continue
    const mention = mentioned.includes(account.externalUserId)
    const accountId = account._id.toHexString()
    const activity = { channelId, threadTs, ts, version, authorId, mention }

    if (!(await recordActivity(account, activity, now))) continue
    keepExcerpt(accountId, `${channelId}:${threadTs}`, ts, message.text, now)
  }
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
    if (type === 'tokens_revoked' || type === 'app_uninstalled') return await handleEnded(envelope)
    const message = messageOf(envelope)

    if (message) await handleMessage(message, deps)
  } catch (error) {
    // Left to be handled again if Slack delivers it again.
    if (key) handled.delete(key)
    throw error
  }
}
