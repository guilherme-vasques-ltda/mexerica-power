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

/** How long a pressed button may take before the pause counts as abandoned by whoever held it. */
export const EFFECT_LEASE_MS = 60_000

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
  /** The paused turn ran for a teammate's message, not the owner's. */
  askedByTeammate?: true
  /** The group chat the turn answered, when exactly one: the only place Reassign works. */
  channelId?: string
  /** The post of that chat it answered (MEP-1787): what Continue goes on answering. */
  chatPostId?: string
  pausedAt: Date
  expiresAt: Date
  settledAt?: Date
  settledBy?: string
  via?: TurnPauseVia
  targetSessionId?: string
  /** While a button's effect is under way: until when its holder has it (recovery.ts). */
  leaseUntil?: Date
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

const UNDERWAY = Object.keys(DECIDED_AFTER) as TurnPauseUnderway[]

export const isUnderway = (status: TurnPauseStatus): status is TurnPauseUnderway =>
  status in DECIDED_AFTER

/** The status as the person who decided it knows it. */
export const decidedStatus = (status: TurnPauseStatus) =>
  isUnderway(status) ? DECIDED_AFTER[status] : status

const keepUntil = (now: Date) => new Date(now.getTime() + TURN_PAUSE_KEEP_MS)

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
        ...(isUnderway(to)
          ? { leaseUntil: new Date(now.getTime() + EFFECT_LEASE_MS) }
          : { deleteAt: keepUntil(now) }),
        ...(by.userId ? { settledBy: by.userId } : {}),
        ...(by.targetSessionId ? { targetSessionId: by.targetSessionId } : {}),
      },
    },
    { returnDocument: 'after' },
  )
}

/** Only the holder of an effect, by its lease, may end it: one that came back late changes nothing. */
const heldAs = ({ _id, status, leaseUntil }: TurnPause) => ({ _id, status, leaseUntil })

/** Puts a pause back when the action that won it had no effect: a person decides again. */
export async function reopenTurnPause(held: TurnPause): Promise<void> {
  await turnPauses().updateOne(heldAs(held), {
    $set: { status: 'paused' },
    $unset: { settledAt: '', settledBy: '', via: '', targetSessionId: '', leaseUntil: '' },
  })
}

/** The effect of an underway button is done: the pause is decided for good. */
export function finishTurnPause(held: TurnPause, now = new Date()): Promise<TurnPause | null> {
  return turnPauses().findOneAndUpdate(
    heldAs(held),
    {
      $set: { status: decidedStatus(held.status), settledAt: now, deleteAt: keepUntil(now) },
      $unset: { leaseUntil: '' },
    },
    { returnDocument: 'after' },
  )
}

/** Takes back a pause that was written but not yet announced, because a wait began meanwhile. */
export async function withdrawTurnPause(id: string): Promise<void> {
  await turnPauses().deleteOne({ _id: id, status: 'paused' })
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
  /** Only the pause of a turn that answered this chat. */
  channelId?: string,
): Promise<number> {
  const result = await turnPauses().updateMany(
    { sessionId, ...open(now), ...(channelId ? { channelId } : {}) },
    {
      $set: {
        status: to,
        settledAt: now,
        via: by.via,
        deleteAt: keepUntil(now),
        ...(by.userId ? { settledBy: by.userId } : {}),
      },
    },
  )

  return result.modifiedCount
}

/** The pause that holds back the session: an open one, or one whose decision is still taking effect. */
export function holdingPauseOfSession(
  sessionId: string,
  now = new Date(),
): Promise<TurnPause | null> {
  return turnPauses().findOne(
    { sessionId, $or: [open(now), { status: { $in: UNDERWAY } }] },
    { sort: { pausedAt: -1 } },
  )
}

export async function eraseTurnPausesOfTeam(teamId: string): Promise<void> {
  await turnPauses().deleteMany({ teamId: sameTeam(teamId) })
}

export async function eraseTurnPausesOfAccount(userId: string): Promise<void> {
  await turnPauses().deleteMany({ $or: [{ ownerUserId: userId }, { settledBy: userId }] })
}
