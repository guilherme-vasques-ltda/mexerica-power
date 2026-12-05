// The cards a bot's device app change or location read waits on (MEP-194), in a collection of
// Mexerica's own. Only the person, in the app, answers one; each answer is used once.
import { db } from '@/lib/db'

import type { DeviceAppId } from './types'

export type DeviceAppCard = {
  app: DeviceAppId
  operation: string
  device: string
  arguments: Record<string, unknown>
}

export type DeviceAppCardStatus = 'open' | 'approved' | 'rejected' | 'consumed' | 'expired'

export type DeviceAppCardDoc = {
  _id: string
  userId: string
  teamId: string
  botId: string
  deviceId: string
  card: DeviceAppCard
  status: DeviceAppCardStatus
  createdAt: Date
  expiresAt: Date
}

export type DeviceAppCardStore = {
  create: (doc: DeviceAppCardDoc) => Promise<void>
  status: (id: string) => Promise<DeviceAppCardStatus | null>
  /** The person's answer, taken only while the card is theirs, open and not expired. */
  decide: (id: string, userId: string, approve: boolean, now: Date) => Promise<boolean>
  /** Spends an approval once; a second call, or an unapproved card, gets false. */
  consume: (id: string) => Promise<boolean>
  expire: (id: string) => Promise<void>
}

const cards = () => db().collection<DeviceAppCardDoc>('mexerica_device_app_cards')

export function mongoDeviceAppCardStore(): DeviceAppCardStore {
  return {
    create: async (doc) => {
      await cards().insertOne(doc)
    },
    status: async (id) =>
      (await cards().findOne({ _id: id }, { projection: { status: 1 } }))?.status ?? null,
    decide: async (id, userId, approve, now) => {
      const result = await cards().updateOne(
        { _id: id, userId, status: 'open', expiresAt: { $gt: now } },
        { $set: { status: approve ? 'approved' : 'rejected' } },
      )

      return result.modifiedCount === 1
    },
    consume: async (id) =>
      (await cards().updateOne({ _id: id, status: 'approved' }, { $set: { status: 'consumed' } }))
        .modifiedCount === 1,
    expire: async (id) => {
      await cards().updateOne({ _id: id, status: 'open' }, { $set: { status: 'expired' } })
    },
  }
}
