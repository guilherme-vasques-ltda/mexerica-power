// The calls waiting for an iPhone (MEP-194). The bot's tool leaves one here; the app, while open,
// asks for the next one and takes it once, with a short lease; its single answer is reserved here
// once, so only one request ever hands it back. This record holds only references and state: who,
// which iPhone, which bot, team, turn and app, the deadlines and the status. The arguments and the
// answer never come here (see bodies.ts), and a TTL removes whatever is left behind.
import { db } from '@/lib/db'

import type { LiveTurn } from './live-turn'
import type { DeviceAppId } from './types'

export type PendingStatus = 'pending' | 'claimed' | 'answering'

/** The turn the call was sent from, checked again before it is taken and before its answer. */
export type PendingTurn = Pick<LiveTurn, 'sessionId' | 'turnKey' | 'jti' | 'mintedAt' | 'messageId'>

export type PendingDeviceAppCall = {
  _id: string
  userId: string
  teamId: string
  botId: string
  installationId: string
  app: DeviceAppId
  op: string
  turn: PendingTurn
  status: PendingStatus
  createdAt: Date
  /** Until when the iPhone may take it. */
  expiresAt: Date
  /** Until when the iPhone that took it may answer. */
  leaseUntil?: Date
  /** The tool still waits and found the turn, team and grant valid until this. */
  aliveUntil: Date
  /** The TTL index removes the record after this, whatever happened. */
  purgeAt: Date
}

export type PendingCallStore = {
  create: (doc: PendingDeviceAppCall) => Promise<void>
  get: (id: string) => Promise<PendingDeviceAppCall | null>
  /** The oldest call still waiting for this install while its tool waits, taken once. */
  claim: (
    userId: string,
    installationId: string,
    now: Date,
    leaseMs: number,
  ) => Promise<PendingDeviceAppCall | null>
  /** Reserves the answer for the install that took the call, while its lease runs; once. */
  reserve: (userId: string, installationId: string, id: string, now: Date) => Promise<boolean>
  /** The tool checked again: the call stays deliverable until then. */
  alive: (id: string, until: Date) => Promise<void>
  /** Removes the call only while it is still in this state; true when this caller removed it. */
  drop: (id: string, status: PendingStatus) => Promise<boolean>
  /** Every call of a removed install. */
  dropInstallation: (userId: string, installationId: string) => Promise<void>
}

const calls = () => db().collection<PendingDeviceAppCall>('mexerica_device_app_calls')

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= Promise.all([
    calls().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    calls().createIndex({ installationId: 1, status: 1, createdAt: 1 }),
  ]).catch((error: unknown) => {
    indexed = null
    throw error
  })

  return indexed
}

export function mongoPendingCallStore(): PendingCallStore {
  return {
    create: async (doc) => {
      await ensureIndexes()
      await calls().insertOne(doc)
    },
    get: async (id) => await calls().findOne({ _id: id }),
    claim: async (userId, installationId, now, leaseMs) =>
      await calls().findOneAndUpdate(
        {
          userId,
          installationId,
          status: 'pending',
          expiresAt: { $gt: now },
          aliveUntil: { $gt: now },
        },
        { $set: { status: 'claimed', leaseUntil: new Date(now.getTime() + leaseMs) } },
        { sort: { createdAt: 1 }, returnDocument: 'after' },
      ),
    reserve: async (userId, installationId, id, now) =>
      (
        await calls().updateOne(
          { _id: id, userId, installationId, status: 'claimed', leaseUntil: { $gt: now } },
          { $set: { status: 'answering' } },
        )
      ).modifiedCount === 1,
    alive: async (id, until) => {
      await calls().updateOne({ _id: id }, { $set: { aliveUntil: until } })
    },
    drop: async (id, status) => (await calls().deleteOne({ _id: id, status })).deletedCount === 1,
    dropInstallation: async (userId, installationId) => {
      await calls().deleteMany({ userId, installationId })
    },
  }
}
