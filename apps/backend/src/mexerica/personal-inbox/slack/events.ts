// What Slack delivers. One delivery per message serves the whole workspace, so every linked
// account it concerns is found here: the ones it mentions and the ones following its thread.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'

import { inboxAccounts } from '../store'
import { markReconnect, withAccess } from '../tokens'

import { applyMessage, readMessage } from './apply'
import { channelOf } from './lookups'
import { memory } from './memory'
import { addGap, markBroken } from './recovery-store'
import { slackReady, slackThreads } from './store'

import type { InboxAccountRow } from '../store'
import type { InboxDeps } from '../types'
import type { Message } from './apply'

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
  const authorizations = Array.isArray(envelope.authorizations) ? envelope.authorizations : []

  return {
    ...message,
    workspaceId,
    delivered: new Set([
      workspaceId,
      ...authorizations.flatMap((each) => string((each as { team_id?: unknown }).team_id) ?? []),
    ]),
    shared: envelope.is_ext_shared_channel === true,
  }
}

/**
 * In a Slack Connect channel the account can belong to another workspace than the delivery. It
 * counts only when its own token sees this channel as shared by both.
 */
async function reaches(account: InboxAccountRow, message: Delivery, deps: InboxDeps) {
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
    if (!(await reaches(account, message, deps))) continue
    const followed = followers.some((row) => row.accountId === account._id.toHexString())

    await applyMessage(account, message, followed, now)
  }
}

/** What could not be handled here is read back later like any other silence. */
async function missed(envelope: SlackEnvelope, now: number): Promise<void> {
  const workspaceId = string(envelope.team_id)

  if (!workspaceId) return
  const accounts = await inboxAccounts().find({ source: 'slack', workspaceId }).toArray()
  const at = typeof envelope.event_time === 'number' ? envelope.event_time * 1000 : now

  await addGap(
    accounts.map((account) => account._id.toHexString()),
    { from: new Date(at - 1000), to: new Date(Math.max(now, at + 1000)) },
  )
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
    if (type === 'tokens_revoked' || type === 'app_uninstalled') return await handleEnded(envelope)
    const message = deliveryOf(envelope)

    if (message) await handleMessage(message, deps)
  } catch (error) {
    // Left to be handled again if Slack delivers it again.
    if (key) handled.delete(key)
    await missed(envelope, now).catch(() => undefined)
    throw error
  }
}
