// One row per completed sign-in, kept after the session ends so the management area can tell when
// people signed in. Holds the account, the time and which app: never an address, a place, a
// device's name or the headers' own text. Presence is not recorded here.
import { config } from '@/config'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import { signInClient } from './client'

import type { SignInApp, SignInSystem } from './client'
import type { ObjectId } from 'mongodb'

export const SIGN_IN_EVENT_RETENTION_DAYS = 180

export type SignInEvent = {
  /** The session's own id, so a sign-in is never counted twice. */
  _id: ObjectId
  userId: string
  at: Date
  app: SignInApp
  system: SignInSystem | null
  /** `session`: read from a session still open when recording began, not recorded as it happened. */
  source: 'recorded' | 'session'
  expiresAt: Date
}

type RecordingStart = { _id: 'recording-start'; startedAt: Date }

type SessionRow = {
  _id: ObjectId
  userId: string
  createdAt: Date
  client?: string
  userAgent?: string
}

export const signInEvents = () => db().collection<SignInEvent>('mexerica_sign_in_events')

/** One row in the same collection with no `expiresAt`, so the TTL index never removes it. */
const start = () => db().collection<RecordingStart>('mexerica_sign_in_events')

const eventOf = (session: SessionRow, source: SignInEvent['source']): SignInEvent => ({
  _id: session._id,
  userId: session.userId,
  at: session.createdAt,
  ...signInClient(session),
  source,
  expiresAt: new Date(session.createdAt.getTime() + SIGN_IN_EVENT_RETENTION_DAYS * 86_400_000),
})

/** Never fails the sign-in. */
export async function recordSignIn(
  session: SessionRow,
  enabled = config.mexericaGestao.peopleEnabled,
): Promise<void> {
  if (!enabled) return
  try {
    await signInEvents().insertOne(eventOf(session, 'recorded'))
  } catch (error) {
    logError('sign_in_events.record_failed', error)
  }
}

/**
 * Notes once when recording began. Sessions open at that moment are real sign-ins, so they are
 * kept too, marked as such; the ones that had already ended left nothing to read.
 */
export async function setupSignInEvents(
  now = new Date(),
  enabled = config.mexericaGestao.peopleEnabled,
): Promise<void> {
  if (!enabled) return
  await Promise.all([
    signInEvents().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    signInEvents().createIndex({ at: -1, _id: -1 }),
    signInEvents().createIndex({ userId: 1, at: -1 }),
  ])
  if (await start().findOne({ _id: 'recording-start' })) return
  const open = db()
    .collection<SessionRow>('user_sessions')
    .find(
      { expiresAt: { $gt: now }, createdAt: { $lte: now } },
      { projection: { userId: 1, createdAt: 1, client: 1, userAgent: 1 } },
    )

  for await (const session of open)
    await signInEvents().updateOne(
      { _id: session._id },
      { $setOnInsert: eventOf(session, 'session') },
      { upsert: true },
    )
  // Last, so a start that failed midway is done again.
  await start().updateOne(
    { _id: 'recording-start' },
    { $setOnInsert: { startedAt: now } },
    { upsert: true },
  )
}

/** Null when recording never began on this server. */
export async function signInsRecordedSince(): Promise<Date | null> {
  return (await start().findOne({ _id: 'recording-start' }))?.startedAt ?? null
}
