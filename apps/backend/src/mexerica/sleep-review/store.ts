// Savings start when a review starts and end at the Box's automatic pause limit
// or its next connection, whichever is earlier. Overlapping intervals on the same
// Box count once. A Box with no automatic pause contributes zero minutes and one
// review without an estimate. Startup and the avoided turn are outside the estimate.
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { db, withTransaction } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { accountDeletionRequested } from '@/mexerica/account-standing'
import { isDuplicateKey } from '@/mexerica/duplicate-key'
import { fenceRow } from '@/mexerica/team-data/fence'

import type { ClientSession } from 'mongodb'

export type WakeReason =
  | 'run'
  | 'change'
  | 'context'
  | 'too_large'
  | 'not_pull'
  | 'history'
  | 'no_ai'
  | 'bad_answer'
  | 'interrupted'
  | 'off'

export type SleepReview = {
  _id: string
  teamId: string
  ownerId: string
  botId: string
  sessionId: string
  deviceId: string
  resourceKey: string
  at: Date
  state: 'asking' | 'answered' | 'done' | 'woke' | 'discarded'
  reason?: WakeReason
  body?: string
  headSha?: string
  commentRetryAt?: Date
  commentPosted?: true
  savedUntil?: Date
  vcpus?: number
}

export const sleepReviews = () => db().collection<SleepReview>('mexerica_sleep_reviews')

export async function setupSleepReviewIndexes() {
  await sleepReviews().createIndexes([
    { key: { at: 1 }, expireAfterSeconds: 395 * 86_400 },
    { key: { teamId: 1, at: 1 } },
    { key: { deviceId: 1, savedUntil: 1 } },
    { key: { ownerId: 1 } },
    { key: { sessionId: 1, state: 1 } },
  ])
}

async function fenceReviewParents(row: SleepReview, session: ClientSession) {
  if (!ObjectId.isValid(row.teamId) || !ObjectId.isValid(row.ownerId)) return false
  const active = { $exists: false }
  const owner = new ObjectId(row.ownerId)

  return (
    (await fenceRow(teams(), { _id: new ObjectId(row.teamId), deletedAt: active }, session)) &&
    (await fenceRow(users(), { _id: owner, deletedAt: active }, session)) &&
    !(await accountDeletionRequested(owner.toHexString(), session)) &&
    (await fenceRow(
      agentConversations(),
      {
        sessionId: row.botId,
        userId: row.ownerId,
        teamId: row.teamId,
        archivedAt: active,
        kind: { $ne: 'channel' },
        avatar: { $type: 'string' },
      },
      session,
    ))
  )
}

export async function insertReview(row: SleepReview): Promise<'claimed' | 'denied' | 'conflict'> {
  let live = false

  try {
    await withTransaction(async (session) => {
      live = await fenceReviewParents(row, session)
      if (live) await sleepReviews().insertOne(row, { session })
    })

    return live ? 'claimed' : 'denied'
  } catch (error) {
    if (isDuplicateKey(error)) return 'conflict'
    throw error
  }
}

export async function canAskForReview(row: SleepReview) {
  let live = false

  await withTransaction(async (session) => {
    live =
      (await fenceReviewParents(row, session)) &&
      Boolean(await sleepReviews().findOne({ _id: row._id, state: 'asking' }, { session }))
  })

  return live
}

export async function discardSleepReview(id: string) {
  await sleepReviews().updateOne(
    { _id: id, state: { $in: ['asking', 'answered'] } },
    {
      $set: { state: 'discarded' },
      $unset: { body: '', savedUntil: '', commentRetryAt: '', commentPosted: '' },
    },
  )
}

export async function boxConnected(deviceId: string, now = new Date()) {
  await sleepReviews().updateMany(
    { deviceId, at: { $lte: now }, savedUntil: { $gt: now } },
    { $set: { savedUntil: now } },
  )
}

export async function sleepSavings(teamId: string, from: Date, to: Date) {
  const woke: Partial<Record<WakeReason, number>> = {}
  const ends = new Map<string, number>()
  let reviews = 0
  let withoutEstimate = 0
  let savedMs = 0

  for await (const row of sleepReviews()
    .find({
      teamId,
      at: { $lt: to },
      $or: [{ at: { $gte: from } }, { state: 'done', savedUntil: { $gt: from } }],
    })
    .sort({ at: 1 })) {
    const inRange = row.at >= from

    if (row.state === 'woke' && inRange && row.reason)
      woke[row.reason] = (woke[row.reason] ?? 0) + 1
    if (row.state !== 'done') continue
    if (inRange) reviews += 1
    if (!row.savedUntil) {
      if (inRange) withoutEstimate += 1
      continue
    }
    const start = Math.max(+from, +row.at, ends.get(row.deviceId) ?? 0)
    const end = Math.min(+to, +row.savedUntil)

    if (end <= start) continue
    savedMs += end - start
    ends.set(row.deviceId, end)
  }

  return { reviews, woke, savedMinutes: savedMs / 60_000, withoutEstimate }
}
