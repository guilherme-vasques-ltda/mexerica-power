// What a public Bot's guest turns keep (MEP-207): one turn at a time per Bot and chat, under a
// lease, with a post that came meanwhile waiting for the next one; the turn's credential, stored
// only as a hash; and how many turns each Bot ran each day, against the daily limit.
import { createHash, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

/** A lease outlives a missed hold or two, never a turn that stopped holding it. */
export const GUEST_LEASE_MS = 3 * 60_000

export type GuestJob = { teamId: string; botId: string; ownerId: string; channelId: string }

type TurnDoc = GuestJob & {
  _id: string
  expiresAt?: Date
  leaseId?: string
  until?: Date
  tokenHash?: string
  pending?: boolean
}
type UsageDoc = Pick<GuestJob, 'teamId' | 'botId' | 'ownerId'> & {
  _id: string
  expiresAt?: Date
  day: string
  turns: number
  notified?: string[]
}

const turns = () => db().collection<TurnDoc>('mexerica_public_bots_turns')
const usage = () => db().collection<UsageDoc>('mexerica_public_bots_usage')

/** How long a lease or a day's count is kept once nothing uses it, so a Bot or chat gone leaves none. */
const KEEP_MS = 2 * 24 * 60 * 60_000
const keptUntil = (now: Date) => new Date(now.getTime() + KEEP_MS)
let indexes: Promise<unknown> | undefined

/** Each kept record expires on its own; a credential is found by its hash. */
function ready() {
  indexes ??= Promise.all([
    turns().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    turns().createIndex({ tokenHash: 1 }, { sparse: true }),
    usage().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // Kept before records expired: they expire from now on.
    turns().updateMany(
      { expiresAt: { $exists: false } },
      { $set: { expiresAt: keptUntil(new Date()) } },
    ),
    usage().updateMany(
      { expiresAt: { $exists: false } },
      { $set: { expiresAt: keptUntil(new Date()) } },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const turnId = (job: Pick<GuestJob, 'botId' | 'channelId'>) => `${job.botId}:${job.channelId}`
const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const duplicate = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000

/** The UTC day a turn counts against. */
export const usageDay = (now: Date) => now.toISOString().slice(0, 10)

/** Takes the chat's turn for this Bot: its lease id, or none while another runs. */
async function claim(job: GuestJob, now: Date): Promise<string | undefined> {
  const leaseId = randomUUID()

  await ready()
  try {
    const doc = await turns().findOneAndUpdate(
      { _id: turnId(job), $or: [{ until: { $lte: now } }, { until: { $exists: false } }] },
      {
        $set: {
          ...job,
          leaseId,
          until: new Date(now.getTime() + GUEST_LEASE_MS),
          expiresAt: keptUntil(now),
          pending: false,
        },
        $unset: { tokenHash: '' },
      },
      { upsert: true, returnDocument: 'after' },
    )

    return doc?.leaseId === leaseId ? leaseId : undefined
  } catch (error) {
    if (duplicate(error)) return undefined
    throw error
  }
}

/**
 * The turn for a new post: a lease when none runs, or none, and the running turn runs once more
 * when it ends. A turn that ended while this one was being marked wanted is taken here instead.
 */
export async function claimGuestTurn(job: GuestJob, now: Date): Promise<string | undefined> {
  const leaseId = await claim(job, now)

  if (leaseId) return leaseId
  await turns().updateOne({ _id: turnId(job) }, { $set: { pending: true } })

  return claim(job, now)
}

/** Keeps the lease while the turn runs; false once it was lost. */
export async function holdGuestTurn(job: GuestJob, leaseId: string, now: Date): Promise<boolean> {
  const held = await turns().updateOne(
    { _id: turnId(job), leaseId, until: { $gt: now } },
    { $set: { until: new Date(now.getTime() + GUEST_LEASE_MS), expiresAt: keptUntil(now) } },
  )

  return held.matchedCount > 0
}

/** Ends the turn: whether a post came while it ran, so another must run. */
export async function releaseGuestTurn(job: GuestJob, leaseId: string, now: Date) {
  const before = await turns().findOneAndUpdate(
    { _id: turnId(job), leaseId },
    {
      $set: { until: now, expiresAt: keptUntil(now), pending: false },
      $unset: { leaseId: '', tokenHash: '' },
    },
    { returnDocument: 'before' },
  )

  return Boolean(before?.pending)
}

/** A new credential for the running turn; only its hash is kept. */
export async function guestTurnToken(job: GuestJob, leaseId: string): Promise<string> {
  const token = `mxgt1.${randomUUID()}${randomUUID()}`.replaceAll('-', '')
  const kept = await turns().updateOne(
    { _id: turnId(job), leaseId },
    { $set: { tokenHash: hash(token) } },
  )

  if (!kept.matchedCount) throw new Error('The guest turn ended')

  return token
}

/** The turn a credential belongs to while its lease holds, or null. */
export async function liveGuestTurn(token: string, now: Date): Promise<GuestJob | null> {
  if (!token.startsWith('mxgt1.')) return null
  const doc = await turns().findOne({ tokenHash: hash(token), until: { $gt: now } })

  return (
    doc && { teamId: doc.teamId, botId: doc.botId, ownerId: doc.ownerId, channelId: doc.channelId }
  )
}

/** Counts one more turn for the Bot today, unless it reached the limit. */
/** Whether the Bot has a guest turn left today, without taking it. */
export async function dailyTurnLeft(job: GuestJob, limit: number, now: Date): Promise<boolean> {
  if (limit <= 0) return false
  await ready()

  return !(await usage().findOne({ _id: `${job.botId}:${usageDay(now)}`, turns: { $gte: limit } }))
}

export async function takeDailyTurn(job: GuestJob, limit: number, now: Date): Promise<boolean> {
  if (limit <= 0) return false
  const day = usageDay(now)
  const today = { _id: `${job.botId}:${day}`, turns: { $lt: limit } }

  await ready()

  try {
    await usage().updateOne(
      today,
      {
        $inc: { turns: 1 },
        $setOnInsert: {
          teamId: job.teamId,
          botId: job.botId,
          ownerId: job.ownerId,
          day,
          expiresAt: keptUntil(now),
        },
      },
      { upsert: true },
    )

    return true
  } catch (error) {
    if (!duplicate(error)) throw error
    // The day's count exists, made by a racing turn or already at the limit: only the limit refuses.
    const counted = await usage().updateOne(today, { $inc: { turns: 1 } })

    return counted.modifiedCount === 1
  }
}

/** True the first time today this Bot's owner is told `reason`. */
export async function firstNoticeToday(job: GuestJob, reason: string, now: Date) {
  const day = usageDay(now)

  try {
    const noted = await usage().updateOne(
      { _id: `${job.botId}:${day}`, notified: { $ne: reason } },
      {
        $addToSet: { notified: reason },
        $setOnInsert: {
          teamId: job.teamId,
          botId: job.botId,
          ownerId: job.ownerId,
          day,
          turns: 0,
          expiresAt: keptUntil(now),
        },
      },
      { upsert: true },
    )

    return noted.matchedCount > 0 || Boolean((noted as { upsertedCount?: number }).upsertedCount)
  } catch (error) {
    if (duplicate(error)) return false
    throw error
  }
}

/** A deleted team's, or a deleted account's Bots', guest turns and counts go with it. */
export async function eraseGuestTurns(scope: { teamId: string } | { ownerId: string }) {
  await turns().deleteMany(scope)
  await usage().deleteMany(scope)
}
