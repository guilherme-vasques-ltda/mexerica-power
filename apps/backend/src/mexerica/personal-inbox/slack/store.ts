// The threads that concern an account: ids, times and why. No text and no names. The channels
// here are the ones known to an account, which is where catching up on missed events would start.
import { db } from '@/lib/db'

import { inboxAccounts, ready as inboxReady } from '../store'

import type { InboxAccountRow, Owner } from '../store'
import type { Collection } from 'mongodb'

/** A thread nobody follows leaves after this long without a new mention. */
const KEPT_MS = 30 * 24 * 60 * 60_000

export type SlackThreadRow = Owner & {
  accountId: string
  channelId: string
  threadTs: string
  /** The last message that concerned the person; empty until one is written. */
  lastTs: string
  /** `lastTs` in microseconds: only grows, so a repeat or a late delivery changes nothing. */
  version: number
  authorId?: string
  mentioned: boolean
  following: boolean
  /** Absent while the thread is followed. */
  expiresAt?: Date
  updatedAt: Date
}

export const slackThreads = (): Collection<SlackThreadRow> =>
  db().collection<SlackThreadRow>('mexerica_inbox_slack_threads')

let indexes: Promise<unknown> | null = null

export function slackReady(): Promise<unknown> {
  indexes ??= Promise.all([
    inboxReady(),
    slackThreads().createIndex({ accountId: 1, channelId: 1, threadTs: 1 }, { unique: true }),
    slackThreads().createIndex({ channelId: 1, threadTs: 1 }),
    slackThreads().createIndex({ accountId: 1, version: -1 }),
    slackThreads().createIndex({ teamId: 1, userId: 1 }),
    slackThreads().createIndex({ userId: 1 }),
    slackThreads().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export type SlackActivity = {
  channelId: string
  threadTs: string
  ts: string
  version: number
  authorId?: string
  mention: boolean
}

/** Writes that something concerning the account happened. False when the account is gone. */
export async function recordActivity(
  account: InboxAccountRow,
  activity: SlackActivity,
  now: number,
): Promise<boolean> {
  const { teamId, userId, membership } = account
  const { channelId, threadTs, ts, version, authorId, mention } = activity
  const accountId = account._id.toHexString()
  const where = { accountId, channelId, threadTs }
  const updatedAt = new Date(now)

  await slackThreads().updateOne(
    where,
    {
      $setOnInsert: {
        teamId,
        userId,
        membership,
        lastTs: '',
        version: 0,
        following: false,
        ...(!mention && { mentioned: false }),
        expiresAt: new Date(now + KEPT_MS),
      },
      $set: { updatedAt, ...(mention && { mentioned: true }) },
    },
    { upsert: true },
  )
  await slackThreads().updateOne(
    { ...where, version: { $lt: version } },
    { $set: { lastTs: ts, version, ...(authorId && { authorId }) } },
  )
  await slackThreads().updateOne(
    { ...where, following: false },
    { $set: { expiresAt: new Date(now + KEPT_MS) } },
  )
  // Disconnected while this was written: nothing of it stays.
  if (await inboxAccounts().countDocuments({ _id: account._id }, { limit: 1 })) return true
  await slackThreads().deleteMany({ accountId })

  return false
}

/** Follows a thread the account already has, or stops. False when it has no such thread. */
export async function followThread(
  accountId: string,
  channelId: string,
  threadTs: string,
  following: boolean,
  now: number,
): Promise<boolean> {
  const where = { accountId, channelId, threadTs }
  const changed = await slackThreads().updateOne(
    where,
    following
      ? { $set: { following: true }, $unset: { expiresAt: '' } }
      : { $set: { following: false, expiresAt: new Date(now + KEPT_MS) } },
  )

  if (changed.matchedCount === 0) return false
  // Nothing else holds it in the Inbox.
  if (!following) await slackThreads().deleteOne({ ...where, mentioned: false })

  return true
}
