import { db } from '@/lib/db'

import type { SealedValue } from './session-crypto'
import type { SealedRows } from './session-vault'

type SessionDoc = { account: string; key: string; value: SealedValue; updatedAt: Date }

let indexes: Promise<unknown> | undefined

export const whatsappSessionCollection = () =>
  db().collection<SessionDoc>('mexerica_whatsapp_sessions')

export function mongoSealedRows(): SealedRows {
  const ready = () => {
    indexes ??= whatsappSessionCollection()
      .createIndex({ account: 1, key: 1 }, { unique: true })
      .catch((error: unknown) => {
        indexes = undefined
        throw error
      })

    return indexes
  }

  return {
    async find(account, keys) {
      await ready()

      return whatsappSessionCollection()
        .find({ account, key: { $in: keys } }, { projection: { _id: 0, key: 1, value: 1 } })
        .toArray()
    },
    async put(account, key, value) {
      await ready()
      await whatsappSessionCollection().updateOne(
        { account, key },
        { $set: { value, updatedAt: new Date() } },
        { upsert: true },
      )
    },
    async remove(account, keys) {
      await whatsappSessionCollection().deleteMany({ account, key: { $in: keys } })
    },
    async removeAll(account) {
      await whatsappSessionCollection().deleteMany({ account })
    },
  }
}
