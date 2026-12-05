// The calls waiting for an iPhone (MEP-194). The bot's tool leaves one here; the app, while open,
// asks for the next one and takes it once, with a short lease; its single answer comes back here
// and is read once by the tool. A call keeps its arguments only until it is taken and its answer
// only until it is read; everything is deleted then, and a TTL removes whatever is left behind.
import { db } from '@/lib/db'

import type { DeviceAppCall, DeviceAppResult } from './transport'

export type PendingStatus = 'pending' | 'claimed' | 'answered'

export type PendingDeviceAppCall = {
  _id: string
  userId: string
  installationId: string
  status: PendingStatus
  call?: DeviceAppCall
  result?: DeviceAppResult
  createdAt: Date
  /** Until when the iPhone may take it. */
  expiresAt: Date
  /** Until when the iPhone that took it may answer. */
  leaseUntil?: Date
  /** The TTL index removes the record after this, whatever happened. */
  purgeAt: Date
}

export type PendingCallStore = {
  create: (doc: PendingDeviceAppCall) => Promise<void>
  get: (id: string) => Promise<PendingDeviceAppCall | null>
  /** The oldest call still waiting for this install, taken once: its lease starts now. */
  claim: (
    userId: string,
    installationId: string,
    now: Date,
    leaseMs: number,
  ) => Promise<DeviceAppCall | null>
  /** The answer of the install that took the call, while its lease runs; once. */
  answer: (
    userId: string,
    installationId: string,
    id: string,
    result: DeviceAppResult,
    now: Date,
  ) => Promise<boolean>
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
    claim: async (userId, installationId, now, leaseMs) => {
      const doc = await calls().findOneAndUpdate(
        { userId, installationId, status: 'pending', expiresAt: { $gt: now } },
        { $set: { status: 'claimed', leaseUntil: new Date(now.getTime() + leaseMs) } },
        { sort: { createdAt: 1 }, returnDocument: 'after' },
      )

      if (!doc?.call) return null
      await calls().updateOne({ _id: doc._id, status: 'claimed' }, { $unset: { call: '' } })

      return doc.call
    },
    answer: async (userId, installationId, id, result, now) =>
      (
        await calls().updateOne(
          { _id: id, userId, installationId, status: 'claimed', leaseUntil: { $gt: now } },
          { $set: { status: 'answered', result }, $unset: { call: '' } },
        )
      ).modifiedCount === 1,
    drop: async (id, status) => (await calls().deleteOne({ _id: id, status })).deletedCount === 1,
    dropInstallation: async (userId, installationId) => {
      await calls().deleteMany({ userId, installationId })
    },
  }
}
