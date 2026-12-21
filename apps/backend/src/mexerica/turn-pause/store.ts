// MEP-1574: the durable record of a paused turn. One row per paused turn; every way out of the
// pause is one conditional update on `status`, so a double click, a reload, a second replica or a
// Stop landing at the same moment can each win it only once.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { TURN_PAUSE_KEEP_MS } from '@/config/mexerica-turn-pause'
import { db } from '@/lib/db'
import { sameTeam } from '@/mexerica/team-data/sign-in-erasure'

import type { PauseCode, PauseSummary } from './observer'
import type { Collection } from 'mongodb'

export const TURN_PAUSE_COLLECTION = 'mexerica_turn_pauses'

/** A button was pressed and its effect is under way: whoever holds it, and only it, finishes it. */
export type TurnPauseUnderway = 'resuming' | 'reassigning' | 'cancelling'

export type TurnPauseDecided = 'resumed' | 'reassigned' | 'cancelled'

export type TurnPauseStatus = 'paused' | TurnPauseUnderway | TurnPauseDecided

/** The decided status each underway one ends in. */
export const DECIDED_AFTER: Record<TurnPauseUnderway, TurnPauseDecided> = {
  resuming: 'resumed',
  reassigning: 'reassigned',
  cancelling: 'cancelled',
}

/** How a pause ended: a button, the conversation's own Stop, or a new message in the session. */
export type TurnPauseVia = 'button' | 'stop' | 'message'

export type TurnPause = {
  _id: string
  teamId: string
  sessionId: string
  /** The conversation's owner, whose queue the paused turn held. */
  ownerUserId: string
  turnKey: string
  streamId: string
  status: TurnPauseStatus
  code: PauseCode
  count: number
  /** A tool identifier only; never arguments, results or error text. */
  tool: string | null
  summary: PauseSummary
  /** The group chat the turn answered, when exactly one: the only place Reassign works. */
  channelId?: string
  pausedAt: Date
  expiresAt: Date
  settledAt?: Date
  settledBy?: string
  via?: TurnPauseVia
  targetSessionId?: string
  deleteAt?: Date
}

export type NewTurnPause = Omit<TurnPause, '_id' | 'status' | 'deleteAt'>

export const turnPauses = (): Collection<TurnPause> =>
  db().collection<TurnPause>(TURN_PAUSE_COLLECTION)

export async function setupTurnPauseIndexes(): Promise<void> {
  const c = turnPauses()

  await c.createIndex({ sessionId: 1, turnKey: 1 }, { unique: true, name: 'turn_pause_turn' })
  await c.createIndex({ sessionId: 1, status: 1, expiresAt: 1 }, { name: 'turn_pause_open' })
  await c.createIndex({ teamId: 1 }, { name: 'turn_pause_team' })
  await c.createIndex({ ownerUserId: 1 }, { name: 'turn_pause_owner' })
  await c.createIndex({ deleteAt: 1 }, { name: 'turn_pause_expire', expireAfterSeconds: 0 })
}

/** The pause of this turn, or null when the turn already has one (a second verdict, a second replica). */
export async function openTurnPause(pause: NewTurnPause): Promise<TurnPause | null> {
  const doc: TurnPause = { ...pause, _id: randomUUID(), status: 'paused' }

  try {
    await turnPauses().insertOne(doc)

    return doc
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return null
    throw error
  }
}

export const findTurnPause = (id: string) => turnPauses().findOne({ _id: id })

const open = (now: Date) => ({ status: 'paused' as const, expiresAt: { $gt: now } })

/** The one transition out of `paused`: the caller that gets the row back is the only one to act on it. */
export function settleTurnPause(
  id: string,
  to: Exclude<TurnPauseStatus, 'paused'>,
  by: { userId?: string; via: TurnPauseVia; targetSessionId?: string },
  now = new Date(),
): Promise<TurnPause | null> {
  return turnPauses().findOneAndUpdate(
    { _id: id, ...open(now) },
    {
      $set: {
        status: to,
        settledAt: now,
        via: by.via,
        deleteAt: new Date(now.getTime() + TURN_PAUSE_KEEP_MS),
        ...(by.userId ? { settledBy: by.userId } : {}),
        ...(by.targetSessionId ? { targetSessionId: by.targetSessionId } : {}),
      },
    },
    { returnDocument: 'after' },
  )
}

/** Puts a pause back when the action that won it failed before it had any effect. */
export async function reopenTurnPause(id: string, from: TurnPauseStatus): Promise<void> {
  await turnPauses().updateOne(
    { _id: id, status: from },
    {
      $set: { status: 'paused' },
      $unset: {
        settledAt: '',
        settledBy: '',
        via: '',
        targetSessionId: '',
        deleteAt: '',
      },
    },
  )
}

/** The effect of an underway button is done: the pause is decided for good. */
export async function finishTurnPause(id: string, now = new Date()): Promise<TurnPause | null> {
  const row = await turnPauses().findOne({ _id: id })

  if (!row || !(row.status in DECIDED_AFTER)) return row

  return turnPauses().findOneAndUpdate(
    { _id: id, status: row.status },
    { $set: { status: DECIDED_AFTER[row.status as TurnPauseUnderway], settledAt: now } },
    { returnDocument: 'after' },
  )
}

/** Takes back a pause that was written but not yet announced, because a wait began meanwhile. */
export async function withdrawTurnPause(id: string): Promise<void> {
  await turnPauses().deleteOne({ _id: id, status: 'paused' })
}

/**
 * A person's Stop meeting the session's open pause. 'won': this Stop ended the pause and may go on
 * to stop the runtime. 'lost': a Continue, a Reassign or a Cancel took it first and holds the
 * effect until it is done, so this Stop has none. 'none': nothing was paused.
 */
export async function stopAgainstPause(
  sessionId: string,
  userId: string,
  now = new Date(),
): Promise<'won' | 'lost' | 'none'> {
  const pause = await openPauseOfSession(sessionId, now)

  if (!pause) {
    // A button took the pause and its effect is under way: whoever holds it finishes it, however
    // long that takes, and this Stop has none of its own.
    const underway = await turnPauses().findOne(
      { sessionId, status: { $in: Object.keys(DECIDED_AFTER) as TurnPauseUnderway[] } },
      { projection: { _id: 1 } },
    )

    return underway ? 'lost' : 'none'
  }

  return (await settleTurnPause(pause._id, 'cancelled', { userId, via: 'stop' }, now))
    ? 'won'
    : 'lost'
}

/** The session's open pause, if any: what a reload shows again. */
export function openPauseOfSession(sessionId: string, now = new Date()): Promise<TurnPause | null> {
  return turnPauses().findOne({ sessionId, ...open(now) }, { sort: { pausedAt: -1 } })
}

/** The pause as the person last left it, for a late click on a card that is already settled. */
export function latestPauseOfSession(sessionId: string): Promise<TurnPause | null> {
  return turnPauses().findOne({ sessionId }, { sort: { pausedAt: -1 } })
}

/** Settles every open pause of a session: its Stop, or a new message that carries the work on. */
export async function settleOpenPauses(
  sessionId: string,
  to: 'cancelled' | 'resumed',
  by: { userId?: string; via: TurnPauseVia },
  now = new Date(),
): Promise<number> {
  const result = await turnPauses().updateMany(
    { sessionId, ...open(now) },
    {
      $set: {
        status: to,
        settledAt: now,
        via: by.via,
        deleteAt: new Date(now.getTime() + TURN_PAUSE_KEEP_MS),
        ...(by.userId ? { settledBy: by.userId } : {}),
      },
    },
  )

  return result.modifiedCount
}

/** Whether a paused turn still holds back the session's queue. */
export async function pauseHoldsQueue(sessionId: string, now = new Date()): Promise<boolean> {
  return Boolean(
    await turnPauses().findOne({ sessionId, ...open(now) }, { projection: { _id: 1 } }),
  )
}

export async function eraseTurnPausesOfTeam(teamId: string): Promise<void> {
  await turnPauses().deleteMany({ teamId: sameTeam(teamId) })
}

export async function eraseTurnPausesOfAccount(userId: string): Promise<void> {
  await turnPauses().deleteMany({ $or: [{ ownerUserId: userId }, { settledBy: userId }] })
}
