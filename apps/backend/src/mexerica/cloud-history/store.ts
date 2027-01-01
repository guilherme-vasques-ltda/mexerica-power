import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { StockQuote } from '../cloud-stock/commerce'
import type { ClientSession } from 'mongodb'

export const CLOUD_HISTORY = 'mexerica_cloud_history'

export type CloudHistoryKind =
  | 'reserved'
  | 'paid'
  | 'delivered'
  | 'renewed'
  | 'payment_failed'
  | 'suspended'
  | 'kept'
  | 'resumed'
  | 'plan_changed'
  | 'cancelled'
  | 'refund_requested'
  | 'refunded'
  | 'reclaimed'
  | 'ended'

export type CloudHistoryEntry = {
  purchase: string
  team: string
  customerId?: string
  kind: CloudHistoryKind
  time: Date
  actor: 'customer' | 'operator' | 'system' | 'provider'
  idempotencyKey: string
  keepUntil?: Date
  paymentQuote?: Pick<StockQuote, 'revision' | 'currency' | 'amountMinor'>
}

export const cloudHistory = () => db().collection<CloudHistoryEntry>(CLOUD_HISTORY)

let indexes: Promise<unknown> | undefined

export function ensureCloudHistoryIndexes(): Promise<unknown> {
  indexes ??= cloudHistory()
    .createIndex({ purchase: 1, idempotencyKey: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export async function appendCloudHistory(entry: CloudHistoryEntry, session: ClientSession) {
  try {
    await cloudHistory().updateOne(
      { purchase: entry.purchase, idempotencyKey: entry.idempotencyKey },
      { $setOnInsert: entry },
      { upsert: true, session },
    )
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
  }
}
