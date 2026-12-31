// The threads that concern an account: ids, times and why. No text and no names. The channels
// here are the ones known to an account, which is where catching up on missed events would start.
import { db } from '@/lib/db'

import { inboxAccounts, ready as inboxReady } from '../store'

import type { InboxAccountRow, Owner } from '../store'
import type { Collection } from 'mongodb'

/** A thread nobody follows leaves after this long without a new mention. */
const KEPT_MS = 30 * 24 * 60 * 60_000

export type SlackThreadMessage = {
  ts: string
  version: number
  mention: boolean
  authorId?: string
}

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
  /** The latest messages that concerned the person, oldest first: a deletion falls back on them. */
  messages?: SlackThreadMessage[]
  /** Kept aside until the account's token confirms that it sees the channel. Never listed. */
  unconfirmed?: (SlackThreadMessage & { from: string })[]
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

export type SlackActivity = SlackThreadMessage & {
  channelId: string
  threadTs: string
  /** Makes the row if there is none; otherwise only a followed thread takes it. */
  create: boolean
}

const MESSAGES_KEPT = 20
const messages = { $ifNull: ['$messages', []] }
const newest = (field: string) => ({ $arrayElemAt: [`$messages.${field}`, -1] })
/** The row reads as its newest message; with none left, it has nothing to show. */
const fromNewest = {
  lastTs: { $ifNull: [newest('ts'), ''] },
  version: { $ifNull: [newest('version'), 0] },
  authorId: newest('authorId'),
}
const others = (compare: '$lt' | '$gt', version: number) => ({
  $filter: { input: messages, cond: { [compare]: ['$$this.version', version] } },
})

/** The latest ones, and every mention among the older: deleting a reply does not forget them. */
const keptOf = (inOrder: object) => ({
  $let: {
    vars: { all: inOrder },
    in: {
      $let: {
        vars: { latest: { $slice: ['$$all', -MESSAGES_KEPT] } },
        in: {
          $concatArrays: [
            {
              $filter: {
                input: '$$all',
                cond: {
                  $and: [
                    '$$this.mention',
                    {
                      $lt: ['$$this.version', { $arrayElemAt: ['$$latest.version', 0] }],
                    },
                  ],
                },
              },
            },
            '$$latest',
          ],
        },
      },
    },
  },
})

/** Adds one message in its place. A repeat or a late delivery changes nothing that shows. */
function withMessage(message: SlackThreadMessage, now: number) {
  const inOrder = {
    $concatArrays: [
      others('$lt', message.version),
      [{ $literal: message }],
      others('$gt', message.version),
    ],
  }

  return [
    {
      $set: {
        messages: keptOf(inOrder),
        mentioned: { $or: [{ $ifNull: ['$mentioned', false] }, message.mention] },
        following: { $ifNull: ['$following', false] },
        updatedAt: new Date(now),
      },
    },
    { $set: fromNewest },
    { $set: { expiresAt: { $cond: ['$following', '$$REMOVE', new Date(now + KEPT_MS)] } } },
  ]
}

/** Disconnected while something was written: nothing of it stays. */
async function stillThere(account: InboxAccountRow) {
  if (await inboxAccounts().countDocuments({ _id: account._id }, { limit: 1 })) return true
  await slackThreads().deleteMany({ accountId: account._id.toHexString() })

  return false
}

function messageOf({ ts, version, mention, authorId }: SlackActivity): SlackThreadMessage {
  return { ts, version, mention, ...(authorId && { authorId }) }
}

/** Writes that something concerning the account happened. False when nothing took it. */
export async function recordActivity(
  account: InboxAccountRow,
  activity: SlackActivity,
  now: number,
): Promise<boolean> {
  const { teamId, userId, membership } = account
  const { channelId, threadTs, create } = activity
  const where = { accountId: account._id.toHexString(), channelId, threadTs }
  const written = await slackThreads().updateOne(
    create ? where : { ...where, following: true },
    [{ $set: { teamId, userId, membership } }, ...withMessage(messageOf(activity), now)],
    { upsert: create },
  )

  return (await stillThere(account)) && written.matchedCount + written.upsertedCount > 0
}

/** Sets a message aside while the account's access to its channel is not confirmed. */
export async function holdActivity(
  account: InboxAccountRow,
  activity: SlackActivity & { from: string },
  now: number,
): Promise<void> {
  const { teamId, userId, membership } = account
  const { channelId, threadTs, create, from } = activity
  const where = { accountId: account._id.toHexString(), channelId, threadTs }

  await slackThreads().updateOne(
    create ? where : { ...where, following: true },
    {
      $setOnInsert: {
        teamId,
        userId,
        membership,
        lastTs: '',
        version: 0,
        mentioned: false,
        following: false,
        expiresAt: new Date(now + KEPT_MS),
      },
      $set: { updatedAt: new Date(now) },
      $push: {
        unconfirmed: { $each: [{ ...messageOf(activity), from }], $slice: -MESSAGES_KEPT },
      },
    },
    { upsert: create },
  )
  await stillThere(account)
}

const nothingHeld = { version: 0, following: false, 'unconfirmed.0': { $exists: false } }

/** Takes what was set aside, once the channel was confirmed, or drops it. */
export async function settleHeld(
  accountId: string,
  row: Pick<SlackThreadRow, 'channelId' | 'threadTs' | 'unconfirmed'>,
  seen: (from: string) => boolean,
  now: number,
): Promise<void> {
  const where = { accountId, channelId: row.channelId, threadTs: row.threadTs }

  for (const { from, ...message } of row.unconfirmed ?? []) {
    if (seen(from)) await slackThreads().updateOne(where, withMessage(message, now))
    await slackThreads().updateOne(where, { $pull: { unconfirmed: { ts: message.ts } } })
  }
  await slackThreads().deleteOne({ ...where, ...nothingHeld })
}

/** The rows one message of a channel is part of. */
export const threadsWith = (channelId: string, ts: string) =>
  slackThreads()
    .find({ channelId, $or: [{ 'messages.ts': ts }, { 'unconfirmed.ts': ts }] })
    .toArray()

/** A message deleted at Slack: each row falls back to what else brought it, or leaves. */
export async function removeMessage(channelId: string, ts: string): Promise<void> {
  await slackThreads().updateMany(
    { channelId, 'unconfirmed.ts': ts },
    {
      $pull: { unconfirmed: { ts } },
    },
  )
  await slackThreads().updateMany({ channelId, 'messages.ts': ts }, [
    { $set: { messages: { $filter: { input: messages, cond: { $ne: ['$$this.ts', ts] } } } } },
    {
      $set: {
        ...fromNewest,
        mentioned: { $anyElementTrue: [{ $ifNull: ['$messages.mention', []] }] },
      },
    },
  ])
  await slackThreads().deleteMany({ channelId, ...nothingHeld })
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

  // Unfollowed: what was set aside only for the follow goes with it.
  if (!following)
    await slackThreads().updateOne(where, { $pull: { unconfirmed: { mention: false } } })
  const changed = await slackThreads().updateOne(
    where,
    following
      ? { $set: { following: true }, $unset: { expiresAt: '' } }
      : { $set: { following: false, expiresAt: new Date(now + KEPT_MS) } },
  )

  if (changed.matchedCount === 0) return false
  // Nothing else holds it in the Inbox.
  if (!following) {
    await slackThreads().deleteOne({
      ...where,
      mentioned: false,
      'unconfirmed.0': { $exists: false },
    })
  }

  return true
}
