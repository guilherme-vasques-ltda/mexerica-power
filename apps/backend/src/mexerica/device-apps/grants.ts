// What each person allowed each of their bots on each of their own devices, one record per app,
// in a collection of Mexerica's own. A grant never reaches another bot, device or person.
import { db } from '@/lib/db'

import type { DeviceAppAccess } from './policy'
import type { DeviceAppId } from './types'

export type DeviceAppGrantKey = {
  userId: string
  /** The team the bot belongs to: a grant never reaches the same bot's id in another team. */
  teamId: string
  /** The bot's conversation (its sessionId). */
  botId: string
  deviceId: string
  app: DeviceAppId
}

export type DeviceAppGrant = DeviceAppGrantKey & {
  access: DeviceAppAccess
  updatedAt: Date
}

export type DeviceAppGrantStore = {
  access: (key: DeviceAppGrantKey) => Promise<DeviceAppAccess | null>
  list: (userId: string, botId?: string) => Promise<DeviceAppGrant[]>
  /** `null` takes the grant away. */
  set: (key: DeviceAppGrantKey, access: DeviceAppAccess | null) => Promise<void>
  /** Every grant on a device the person removed, for every bot. */
  forgetDevice: (userId: string, deviceId: string) => Promise<void>
}

/** Every Bot, device and app of one person: past it, a screen would read a saved grant as none. */
const MAX_GRANTS = 5000

const grants = () => db().collection<DeviceAppGrant>('mexerica_device_app_grants')

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= grants()
    .createIndex({ userId: 1, teamId: 1, botId: 1, deviceId: 1, app: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexed = null
      throw error
    })

  return indexed
}

const keyFilter = ({ userId, teamId, botId, deviceId, app }: DeviceAppGrantKey) => ({
  userId,
  teamId,
  botId,
  deviceId,
  app,
})

export function mongoDeviceAppGrantStore(): DeviceAppGrantStore {
  return {
    access: async (key) => {
      const doc = await grants().findOne(keyFilter(key), { projection: { access: 1 } })

      return doc?.access === 'read' || doc?.access === 'readWrite' ? doc.access : null
    },
    list: async (userId, botId) =>
      await grants()
        .find({ userId, ...(botId ? { botId } : {}) }, { projection: { _id: 0 } })
        .limit(MAX_GRANTS)
        .toArray(),
    set: async (key, access) => {
      await ensureIndexes()
      if (!access) {
        await grants().deleteOne(keyFilter(key))

        return
      }
      await grants().updateOne(
        keyFilter(key),
        { $set: { access, updatedAt: new Date() } },
        { upsert: true },
      )
    },
    forgetDevice: async (userId, deviceId) => {
      await grants().deleteMany({ userId, deviceId })
    },
  }
}
