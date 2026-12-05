// The person's iPhones that answer device apps (MEP-194), in a collection of Mexerica's own. An
// installation is a revocable record of one app install signed in as that person: an opaque id the
// app keeps in its Keychain, a label, its platform and the operations it says it can run. It is
// never a computer or a runtime: nothing runs agents on it, and it only answers device app calls.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import { DEVICE_APP_OPERATIONS } from './policy'

import type { DeviceAppId } from './types'

export type DeviceAppInstallation = {
  _id: string
  userId: string
  label: string
  platform: 'ios'
  /** `app.op` pairs of protocol v1 this install can run. */
  operations: string[]
  createdAt: Date
  lastSeenAt: Date
}

export type DeviceAppInstallationStore = {
  /** The person's own install with this id, or null for anyone else's or a revoked one. */
  get: (userId: string, id: string) => Promise<DeviceAppInstallation | null>
  list: (userId: string) => Promise<DeviceAppInstallation[]>
  /** Keeps the id when it is already this person's; anything else gets a new one. */
  register: (
    userId: string,
    wanted: string | undefined,
    fields: Pick<DeviceAppInstallation, 'label' | 'operations'>,
    now: Date,
  ) => Promise<DeviceAppInstallation | null>
  touch: (userId: string, id: string, now: Date) => Promise<void>
  /** True when it was there and is gone now. */
  revoke: (userId: string, id: string) => Promise<boolean>
}

/** How many installs one person keeps; the next one is refused until one is removed. */
export const MAX_INSTALLATIONS = 20

/** The apps an iPhone answers in version 1: Notes stays on the Mac. */
export const IPHONE_APPS: readonly DeviceAppId[] = ['calendar', 'reminders', 'contacts', 'location']

/** The `app.op` pairs an iPhone may announce, in a stable order. */
export function iphoneOperations(announced: Record<string, unknown>): string[] {
  return IPHONE_APPS.flatMap((app) => {
    const ops = announced[app]

    if (!Array.isArray(ops)) return []

    return Object.keys(DEVICE_APP_OPERATIONS[app])
      .filter((op) => ops.includes(op))
      .map((op) => `${app}.${op}`)
  })
}

export const newInstallationId = () => `ios_${randomUUID().replaceAll('-', '')}`

const installations = () =>
  db().collection<DeviceAppInstallation>('mexerica_device_app_installations')

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= installations()
    .createIndex({ userId: 1 })
    .catch((error: unknown) => {
      indexed = null
      throw error
    })

  return indexed
}

export function mongoDeviceAppInstallationStore(): DeviceAppInstallationStore {
  return {
    get: async (userId, id) => await installations().findOne({ _id: id, userId }),
    list: async (userId) =>
      await installations().find({ userId }).limit(MAX_INSTALLATIONS).toArray(),
    register: async (userId, wanted, fields, now) => {
      await ensureIndexes()
      if (wanted) {
        const kept = await installations().findOneAndUpdate(
          { _id: wanted, userId },
          { $set: { ...fields, lastSeenAt: now } },
          { returnDocument: 'after' },
        )

        if (kept) return kept
      }
      if ((await installations().countDocuments({ userId })) >= MAX_INSTALLATIONS) return null
      const doc: DeviceAppInstallation = {
        _id: newInstallationId(),
        userId,
        platform: 'ios',
        ...fields,
        createdAt: now,
        lastSeenAt: now,
      }

      await installations().insertOne(doc)

      return doc
    },
    touch: async (userId, id, now) => {
      await installations().updateOne(
        { _id: id, userId, lastSeenAt: { $lt: new Date(now.getTime() - 30_000) } },
        { $set: { lastSeenAt: now } },
      )
    },
    revoke: async (userId, id) =>
      (await installations().deleteOne({ _id: id, userId })).deletedCount === 1,
  }
}
