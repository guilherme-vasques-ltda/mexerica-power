import { createHash } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

export type BotDispatchProvider = 'github' | 'linear'

export type BotDispatchDeliveryKey = {
  provider: BotDispatchProvider
  deliveryId: string
  resourceKey: string
  botId: string
}

type BotDispatchDeliveryDoc = BotDispatchDeliveryKey & {
  _id: string
  sessionId?: string
  createdAt: Date
}

const COLLECTION = 'mexerica_bot_dispatch_deliveries'
const RETENTION_SECONDS = 30 * 86_400

export const botDispatchDeliveries = (): Collection<BotDispatchDeliveryDoc> =>
  db().collection<BotDispatchDeliveryDoc>(COLLECTION)

export async function setupBotDispatchIndexes(): Promise<void> {
  await botDispatchDeliveries().createIndex(
    { createdAt: 1 },
    { expireAfterSeconds: RETENTION_SECONDS, name: 'bot_dispatch_deliveries_ttl' },
  )
}

export function buildDeliveryKey(input: BotDispatchDeliveryKey): string {
  return createHash('sha256')
    .update(JSON.stringify([input.provider, input.deliveryId, input.resourceKey, input.botId]))
    .digest('hex')
}

export async function claimBotDispatchDelivery(input: BotDispatchDeliveryKey): Promise<boolean> {
  const key = buildDeliveryKey(input)

  try {
    await botDispatchDeliveries().insertOne({
      _id: key,
      ...input,
      createdAt: new Date(),
    })

    return true
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return false
    throw error
  }
}

export async function releaseBotDispatchDelivery(input: BotDispatchDeliveryKey): Promise<void> {
  await botDispatchDeliveries().deleteOne({ _id: buildDeliveryKey(input) })
}

export async function recordBotDispatchSession(
  input: BotDispatchDeliveryKey,
  sessionId: string,
): Promise<void> {
  await botDispatchDeliveries().updateOne({ _id: buildDeliveryKey(input) }, { $set: { sessionId } })
}
