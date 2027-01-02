// Who let which Bot start a conversation (MEP-1769), what it decided lately, and one count per
// person and day shared by everything that speaks unasked. No row means off.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { DAY, DEFAULT_PREFERENCES } from '@/mexerica/berga/brief-policy'
import { isDuplicateKey } from '@/mexerica/berga/brief-store'

import { MAX_ASKS_PER_BOT, MAX_PER_PERSON } from './policy'

import type { InitiativeState } from './policy'
import type { TeamDataEntry } from '../team-data/registry'

export type FactKind = 'waiting' | 'finished' | 'deadline'
export type InitiativeResult = 'spoke' | 'quiet' | 'failed'
export type InitiativeDecision = {
  at: Date
  result: InitiativeResult
  kind: FactKind
  /** Why, in the Bot's own short words. */
  reason?: string
}

export type Initiative = InitiativeState & {
  /** `<userId>:<botId>`: a preference is one person's, about one Bot. */
  _id: string
  userId: string
  teamId: string
  botId: string
  nextLookAt: Date
  leaseId?: string
  /** Facts it already thought about, so one is never brought up twice. */
  seen?: string[]
  /** Facts whose check failed in this round: thought about again once no other is left. */
  failedFacts?: string[]
  decisions?: InitiativeDecision[]
  /** A message on its way: finished, never sent again, when the server stopped halfway. */
  pending?: { postId: string; fact: string; kind: FactKind; reason: string; day: string }
  /** When it turned itself off for lack of answers; gone once the person turns it on again. */
  turnedOffAt?: Date
  updatedAt: Date
}

const MAX_SEEN = 200

export const MAX_DECISIONS = 20
export const LOOK_EVERY_MS = 30 * 60_000
const LEASE_MS = 5 * 60_000

export const initiatives = () => db().collection<Initiative>('mexerica_bot_initiative')

type Outreach = { _id: string; userId: string; count: number; ids: string[]; expireAt: Date }
export const outreach = () => db().collection<Outreach>('mexerica_person_outreach')

export async function setupInitiativeIndexes(): Promise<void> {
  await initiatives().createIndex({ enabled: 1, nextLookAt: 1 }, { name: 'initiative_due' })
  await initiatives().createIndex({ userId: 1 }, { name: 'initiative_user' })
  await initiatives().createIndex({ teamId: 1 }, { name: 'initiative_team' })
  await initiatives().createIndex({ botId: 1 }, { name: 'initiative_bot' })
  await outreach().createIndex({ userId: 1 }, { name: 'outreach_user' })
  await outreach().createIndex({ expireAt: 1 }, { name: 'outreach_expire', expireAfterSeconds: 0 })
}

export const initiativeId = (userId: string, botId: string) => `${userId}:${botId}`

export type InitiativeChoice = { userId: string; teamId: string; botId: string }

export const readInitiative = ({ userId, botId }: InitiativeChoice) =>
  initiatives().findOne({ _id: initiativeId(userId, botId) })

/**
 * Keeps what the person chose. Turning it on again forgets the messages they had not answered.
 * Without `create`, only a choice already kept changes; null when there is none. The zone is the
 * person's: every Bot of theirs follows the latest one, so all count the same day.
 */
export async function saveInitiative(
  { userId, teamId, botId }: InitiativeChoice,
  change: { enabled?: boolean; quietStart?: number; quietEnd?: number; timeZone: string },
  now: Date,
  create = true,
): Promise<Initiative | null> {
  const { quietStart, quietEnd } = DEFAULT_PREFERENCES
  const fresh = { userId, teamId, botId, enabled: false, quietStart, quietEnd, nextLookAt: now }
  const saved = await initiatives().findOneAndUpdate(
    { _id: initiativeId(userId, botId) },
    {
      $set: { ...change, updatedAt: now, ...(change.enabled ? { unanswered: 0 } : {}) },
      ...(change.enabled ? { $unset: { turnedOffAt: '' } } : {}),
      $setOnInsert: Object.fromEntries(Object.entries(fresh).filter(([key]) => !(key in change))),
    },
    { upsert: create, returnDocument: 'after' },
  )

  await initiatives().updateMany({ userId }, { $set: { timeZone: change.timeZone } })

  return saved
}

/** Takes the next Bot due for a look. One server gets it; a lost one is due again after the lease. */
export async function claimDue(now: Date): Promise<Initiative | null> {
  return await initiatives().findOneAndUpdate(
    { enabled: true, nextLookAt: { $lte: now } },
    { $set: { leaseId: randomUUID(), nextLookAt: new Date(now.getTime() + LEASE_MS) } },
    { sort: { nextLookAt: 1 }, returnDocument: 'after' },
  )
}

const held = ({ _id, leaseId }: Initiative) => ({ _id, leaseId, enabled: true })

/** Ends the look. A person who turned it off meanwhile keeps it off. */
export async function release(row: Initiative, now: Date): Promise<void> {
  await initiatives().updateOne(
    { _id: row._id, leaseId: row.leaseId },
    {
      $set: { nextLookAt: new Date(now.getTime() + LOOK_EVERY_MS), updatedAt: now },
      $unset: { leaseId: '' },
    },
  )
}

/**
 * Counts a model call before it is made, so one that fails or stays quiet is counted too. A `test`
 * the person asked for holds no lease. False when the day is full.
 */
export async function countAsk(row: Initiative, day: string, test = false): Promise<boolean> {
  const today = (count: string) => ({
    $cond: [{ $eq: ['$day', day] }, { $ifNull: [count, 0] }, 0],
  })
  const { matchedCount } = await initiatives().updateOne(
    {
      ...(test ? { _id: row._id, enabled: true } : held(row)),
      $or: [{ day: { $ne: day } }, { asksToday: { $lt: MAX_ASKS_PER_BOT } }],
    },
    [
      {
        $set: {
          day,
          asksToday: { $add: [today('$asksToday'), 1] },
          spokenToday: today('$spokenToday'),
        },
      },
    ],
  )

  return matchedCount > 0
}

const seen = (fact: string) => ({ $each: [fact], $slice: -MAX_SEEN })

/** Keeps what it decided. Staying quiet about a fact is final; a check that failed is not. */
export async function recordDecision(
  row: Initiative,
  decision: InitiativeDecision,
  fact: string,
): Promise<void> {
  const failed = decision.result === 'failed'
  const before = row.failedFacts ?? []
  // One that fails again had its turn back because all had failed: a new round starts with it.
  const failedFacts = before.includes(fact) ? [fact] : [...before, fact].slice(-MAX_SEEN)

  await initiatives().updateOne(
    { _id: row._id, leaseId: row.leaseId },
    {
      ...(failed ? { $set: { failedFacts } } : {}),
      $push: {
        decisions: { $each: [decision], $slice: -MAX_DECISIONS },
        ...(failed ? {} : { seen: seen(fact) }),
      },
    },
  )
}

/** False when the person turned it off, or another server took over, since the look began. */
export async function holdMessage(
  row: Initiative,
  pending: NonNullable<Initiative['pending']>,
): Promise<boolean> {
  const { matchedCount } = await initiatives().updateOne(held(row), { $set: { pending } })

  return matchedCount > 0
}

/** The held message found the person's day full: it was never sent, and it is no failure. */
export async function dropMessage(row: Initiative, postId: string): Promise<void> {
  await initiatives().updateOne(
    { _id: row._id, 'pending.postId': postId },
    { $unset: { pending: '' } },
  )
}

/** The held message was posted, or never will be. Counted once, whoever finishes it. */
export async function settleMessage(row: Initiative, posted: boolean, now: Date): Promise<void> {
  const { pending } = row

  if (!pending) return
  await initiatives().updateOne(
    { _id: row._id, 'pending.postId': pending.postId },
    {
      $unset: { pending: '' },
      ...(posted
        ? {
            $set: { lastSpokenAt: now },
            $inc: { unanswered: 1, ...(row.day === pending.day ? { spokenToday: 1 } : {}) },
          }
        : {}),
      $push: {
        seen: seen(pending.fact),
        decisions: {
          $each: [
            {
              at: now,
              result: posted ? ('spoke' as const) : ('failed' as const),
              kind: pending.kind,
              reason: pending.reason,
            },
          ],
          $slice: -MAX_DECISIONS,
        },
      },
    },
  )
}

export async function clearUnanswered(row: Initiative): Promise<void> {
  await initiatives().updateOne({ _id: row._id }, { $set: { unanswered: 0 } })
}

export async function turnOff(row: Initiative, now: Date): Promise<void> {
  await initiatives().updateOne(held(row), {
    $set: { enabled: false, updatedAt: now, turnedOffAt: now },
    $unset: { leaseId: '' },
  })
}

const outreachId = (userId: string, day: string) => `${userId}:${day}`

export async function outreachOn(userId: string, day: string): Promise<number> {
  return (await outreach().findOne({ _id: outreachId(userId, day) }))?.count ?? 0
}

/**
 * Takes one of the person's messages of the day, for anything that speaks unasked. The same `id`
 * takes one place however often it asks; false when the day is full. `day` is in the person's one zone
 * (`saveInitiative`), or two callers would count two different days.
 */
export async function claimOutreach(
  userId: string,
  day: string,
  id: string,
  now: Date,
): Promise<boolean> {
  const _id = outreachId(userId, day)
  const take = () =>
    outreach().updateOne(
      { _id, count: { $lt: MAX_PER_PERSON }, ids: { $ne: id } },
      {
        $inc: { count: 1 },
        $push: { ids: id },
        $setOnInsert: { userId, expireAt: new Date(now.getTime() + 3 * DAY) },
      },
      { upsert: true },
    )

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await take()

      return true
    } catch (error) {
      // Another first message of the day made the row meanwhile, or the row did not match.
      if (!isDuplicateKey(error)) throw error
    }
  }

  // Full, unless this very message already has its place.
  return Boolean(await outreach().findOne({ _id, ids: id }))
}

export const INITIATIVE_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_bot_initiative',
    holds: 'Which Bots each person lets start a conversation, and what each one decided lately',
    exported: false,
    why: 'A person’s own choice about their Bot, not team data',
    eraseTeam: (teamId) => initiatives().deleteMany({ teamId }),
    eraseAccount: (userId) => initiatives().deleteMany({ userId }),
  },
  {
    collection: 'mexerica_person_outreach',
    holds: 'How many unasked messages each person got per day',
    exported: false,
    why: 'Rate limit state',
    eraseAccount: (userId) => outreach().deleteMany({ userId }),
    expiresWithin: '3 days',
  },
]
