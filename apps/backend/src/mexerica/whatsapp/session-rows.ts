import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { SealedValue } from './session-crypto'
import type { SealedRows } from './session-vault'

type SessionDoc = {
  account: string
  key: string
  value: SealedValue | null
  seq: number
  updatedAt: Date
}
type ClearDoc = { _id: string; seq: number }

let indexes: Promise<unknown> | undefined

export const whatsappSessionCollection = () =>
  db().collection<SessionDoc>('mexerica_whatsapp_sessions')
export const whatsappSessionClears = () =>
  db().collection<ClearDoc>('mexerica_whatsapp_session_clears')

const DUPLICATE_KEY = 11000

function ensureIndexes(): Promise<unknown> {
  indexes ??= whatsappSessionCollection()
    .createIndex({ account: 1, key: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export function mongoSealedRows(): SealedRows {
  return {
    async find(account, keys) {
      await ensureIndexes()

      return whatsappSessionCollection()
        .find({ account, key: { $in: keys } }, { projection: { _id: 0, key: 1, value: 1, seq: 1 } })
        .toArray()
    },
    async put(account, key, value, seq) {
      await ensureIndexes()
      try {
        await whatsappSessionCollection().updateOne(
          { account, key, $or: [{ seq: { $lt: seq } }, { seq: { $exists: false } }] },
          { $set: { value, seq, updatedAt: new Date() } },
          { upsert: true },
        )
      } catch (error) {
        // A newer row exists: the filter missed it and the insert hit the unique index.
        if (!(error instanceof MongoServerError && error.code === DUPLICATE_KEY)) throw error
      }
    },
    async reseal(account, key, value, seq) {
      await whatsappSessionCollection().updateOne(
        { account, key, seq },
        { $set: { value, updatedAt: new Date() } },
      )
    },
    async drop(account, key, seq) {
      await whatsappSessionCollection().deleteOne({ account, key, seq })
    },
    async clear(account, seq) {
      await whatsappSessionClears().updateOne({ _id: account }, { $max: { seq } }, { upsert: true })
      await whatsappSessionCollection().deleteMany({
        account,
        $or: [{ seq: { $lt: seq } }, { seq: { $exists: false } }],
      })
    },
    async clearedSeq(account) {
      return (await whatsappSessionClears().findOne({ _id: account }))?.seq ?? 0
    },
  }
}
