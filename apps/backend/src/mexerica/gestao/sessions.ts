// The management area's own sign-in sessions. Not the app's: a session here is made only after the
// passkey, keeps only a hash of its token, ends after 30 idle minutes or 8 hours, and is refused
// the moment the account loses its grant or is cut off the way the app cuts its own sessions. It is
// good only from the network it began at: from another one, the operator signs in again, passkey
// included.
import { createHash, randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { getNuphosUserForCredential } from '@/lib/identity/auth'

import { addressHash } from './address'

export const SESSION_IDLE_MS = 30 * 60_000
export const SESSION_MAX_MS = 8 * 60 * 60_000
const TOKEN = /^[A-Za-z0-9_-]{43}$/

export type GestaoSessionRow = {
  _id: ObjectId
  tokenHash: string
  userId: string
  createdAt: Date
  /** When the passkey answered; the session exists only after it. */
  passkeyAt: Date
  lastSeenAt: Date
  expiresAt: Date
  /** The network it began at (address.ts), salted by the token, which is never stored. */
  addressHash?: string
  endedAt?: Date
}

export type LiveGestaoSession = { id: string; userId: string; passkeyAt: Date }

export const gestaoSessions = () => db().collection<GestaoSessionRow>('mexerica_gestao_sessions')

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

let indexes: Promise<unknown> | undefined

function ensureIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    gestaoSessions().createIndex({ tokenHash: 1 }, { unique: true }),
    gestaoSessions().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    gestaoSessions().createIndex({ userId: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const deletionRequests = () =>
  db().collection<{ _id: string; status: string }>('account_deletion_requests')

/** A new session after a passkey: a fresh 32-byte token every time, never one the browser sent. */
export async function startGestaoSession(
  userId: string,
  passkeyAt: Date,
  now = new Date(),
  clientIp?: string,
): Promise<{ token: string; expiresAt: Date }> {
  await ensureIndexes()
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(now.getTime() + SESSION_MAX_MS)

  await gestaoSessions().insertOne({
    _id: new ObjectId(),
    tokenHash: hash(token),
    userId,
    createdAt: now,
    passkeyAt,
    lastSeenAt: now,
    expiresAt,
    addressHash: addressHash(token, clientIp),
  })

  return { token, expiresAt }
}

/**
 * The live session behind a token, or null: unknown, ended, idle too long, past its end, used from
 * another network, or its account deleted, disabled, asked to be deleted, or with its sessions cut
 * after this one began.
 */
export async function findGestaoSession(
  token: string | undefined,
  now = new Date(),
  clientIp?: string,
): Promise<LiveGestaoSession | null> {
  if (!token || !TOKEN.test(token)) return null
  const row = await gestaoSessions().findOne({ tokenHash: hash(token) })

  if (
    !row ||
    row.endedAt ||
    row.expiresAt <= now ||
    row.addressHash !== addressHash(token, clientIp) ||
    now.getTime() - row.lastSeenAt.getTime() >= SESSION_IDLE_MS
  )
    return null
  const [user, deletion] = await Promise.all([
    getNuphosUserForCredential(row.userId, row.createdAt),
    deletionRequests().findOne(
      { _id: row.userId, status: { $ne: 'completed' } },
      { projection: { _id: 1 } },
    ),
  ])

  if (!user || deletion) return null

  return { id: row._id.toHexString(), userId: row.userId, passkeyAt: row.passkeyAt }
}

/** Counts as use only once the grant was checked too, so a refused request keeps no session alive. */
export const touchGestaoSession = (id: string, now = new Date()) =>
  gestaoSessions().updateOne(
    { _id: new ObjectId(id), endedAt: { $exists: false } },
    { $set: { lastSeenAt: now } },
  )

export async function endGestaoSession(token: string | undefined, now = new Date()) {
  if (!token || !TOKEN.test(token)) return false
  const result = await gestaoSessions().updateOne(
    { tokenHash: hash(token), endedAt: { $exists: false } },
    { $set: { endedAt: now } },
  )

  return result.modifiedCount === 1
}

/** Every session of an account, when its grant ends or the account goes. */
export const endAccountGestaoSessions = (userId: string, now = new Date()) =>
  gestaoSessions().updateMany({ userId, endedAt: { $exists: false } }, { $set: { endedAt: now } })

export const forgetAccountGestaoSessions = (userId: string) =>
  gestaoSessions().deleteMany({ userId })
