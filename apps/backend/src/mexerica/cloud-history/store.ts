import { db } from '@/lib/db'

import type { StockQuote } from '../cloud-stock/commerce'
import type { ClientSession } from 'mongodb'

export const paymentQuoteOf = ({ version, currency, amountMinor }: StockQuote) => ({
  version,
  currency,
  amountMinor,
})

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
  | 'cancel_undone'
  | 'refund_requested'
  | 'refunded'
  | 'payment_resolved'
  | 'handoff_resolved'
  | 'refund_retried'
  | 'credits_granted'
  | 'reclaimed'
  | 'ended'

export type CloudHistoryEntry = {
  purchase: string
  team: string
  kind: CloudHistoryKind
  time: Date
  actor: 'customer' | 'operator' | 'system' | 'provider'
  actorId?: string
  idempotencyKey: string
  keepUntil?: Date
  paymentQuote?: Pick<StockQuote, 'version' | 'currency' | 'amountMinor'>
  actionQuote?: Pick<
    StockQuote,
    'version' | 'currency' | 'amountMinor' | 'audience' | 'people' | 'interval' | 'units'
  >
  reason?: string
  refund?: { amountMinor: number; currency: string }
  credits?: number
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
  await cloudHistory().updateOne(
    { purchase: entry.purchase, idempotencyKey: entry.idempotencyKey },
    { $setOnInsert: entry },
    { upsert: true, session },
  )
}
