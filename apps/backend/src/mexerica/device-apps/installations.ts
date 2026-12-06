// The person's iPhones that answer device apps (MEP-194), in a collection of Mexerica's own. An
// installation is a revocable record of one app install signed in as that person: an opaque id the
// app keeps in its Keychain, a label, its platform and the operations it says it can run. A secret
// made at registration proves each wait and answer comes from that install: the iPhone keeps it in
// its Keychain and the server only its hash. It is never a computer or a runtime: nothing runs
// agents on it, and it only answers device app calls.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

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
  /** The app keeps each write's idempotency key; an install without it is sent no write. */
  writeKeys?: boolean
  /** SHA-256 of the install's secret; the secret itself lives only in the iPhone's Keychain. */
  credentialHash: string
  /** When the secret stops working; an install made before it had none gets one on its next call. */
  credentialExpiresAt?: Date
  /** One of MAX_INSTALLATIONS places, unique per person, so the limit holds under any race. */
  slot: number
  createdAt: Date
  lastSeenAt: Date
}

export type DeviceAppInstallationStore = {
  /** The person's own install with this id, or null for anyone else's or a revoked one. */
  get: (userId: string, id: string) => Promise<DeviceAppInstallation | null>
  list: (userId: string) => Promise<DeviceAppInstallation[]>
  /**
   * Keeps the id when it is this person's and the secret matches; anything else is a new install
   * with a new secret, returned this once. Null when the person already has MAX_INSTALLATIONS.
   */
  register: (
    userId: string,
    wanted: { id: string; credential: string | undefined } | undefined,
    fields: Pick<DeviceAppInstallation, 'label' | 'operations' | 'writeKeys'>,
    now: Date,
  ) => Promise<RegisteredInstallation | null>
  touch: (userId: string, id: string, now: Date) => Promise<void>
  /**
   * A new secret in place of the one hashed as `oldHash`, which stops working, only while that one
   * is still before its deadline by the database's own clock as it writes; null if it changed or
   * ran out first. The new deadline counts from `now`.
   */
  rotate: (
    userId: string,
    id: string,
    oldHash: string,
    now: Date,
  ) => Promise<RegisteredInstallation | null>
  /** Gives an install that has no deadline yet one, keeping its secret. */
  setExpiry: (userId: string, id: string, oldHash: string, expiresAt: Date) => Promise<void>
  /** True when it was there and is gone now. */
  revoke: (userId: string, id: string) => Promise<boolean>
  /**
   * Removes the install only while it still holds the secret hashed as `hash`, with the deadline
   * `expiresAt`, already past at `now`; false when a renewal or anything else changed it first.
   */
  revokeExpired: (
    userId: string,
    id: string,
    seen: { hash: string; expiresAt: Date },
    now: Date,
  ) => Promise<boolean>
}

export type RegisteredInstallation = { install: DeviceAppInstallation; credential?: string }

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

/**
 * How an app that keeps each write's idempotency key says so: `writes: ["keyed"]` among its
 * operations, where a server from before the keys reads no app and ignores it.
 */
export function keepsWriteKeys(announced: Record<string, unknown>): boolean {
  const writes = announced.writes

  return Array.isArray(writes) && writes.includes('keyed')
}

/** How long an install's secret works; the open app gets a new one before then. */
export const CREDENTIAL_TTL_MS = 30 * 86_400_000
/** From this close to the deadline, the app's next registration hands it a new secret. */
export const CREDENTIAL_RENEW_MS = 7 * 86_400_000

export const credentialDeadline = (now: Date) => new Date(now.getTime() + CREDENTIAL_TTL_MS)

/** `unset` for an install made before secrets had a deadline. */
export function credentialState(
  install: Pick<DeviceAppInstallation, 'credentialExpiresAt'>,
  now: Date,
): 'valid' | 'renew' | 'expired' | 'unset' {
  if (!install.credentialExpiresAt) return 'unset'
  const left = install.credentialExpiresAt.getTime() - now.getTime()

  if (left <= 0) return 'expired'

  return left <= CREDENTIAL_RENEW_MS ? 'renew' : 'valid'
}

/** False past the deadline; an install made before deadlines gets one now and keeps working. */
export async function credentialInTime(
  store: DeviceAppInstallationStore,
  install: DeviceAppInstallation,
  now: Date,
): Promise<boolean> {
  const state = credentialState(install, now)

  if (state === 'unset')
    await store.setExpiry(
      install.userId,
      install._id,
      install.credentialHash,
      credentialDeadline(now),
    )

  return state !== 'expired'
}

export const newInstallationId = () => `ios_${randomUUID().replaceAll('-', '')}`

export const newInstallationCredential = () => `idc_${randomBytes(32).toString('base64url')}`

export const hashInstallationCredential = (credential: string) =>
  createHash('sha256').update(credential).digest('hex')

/** Whether the secret the iPhone presented is this install's, in constant time. */
export function credentialMatches(
  install: Pick<DeviceAppInstallation, 'credentialHash'>,
  presented: string | undefined,
): boolean {
  if (!presented || presented.length > 200 || !install.credentialHash) return false
  const given = Buffer.from(hashInstallationCredential(presented), 'hex')
  const kept = Buffer.from(install.credentialHash, 'hex')

  return given.length === kept.length && timingSafeEqual(given, kept)
}

/**
 * Puts a new install in the first free slot. The store refuses a slot already taken (a unique
 * index on person and slot), so two registrations at once never get past MAX_INSTALLATIONS:
 * the loser tries the next free slot, and with none left the answer is null.
 */
export async function placeInFreeSlot(
  used: () => Promise<number[]>,
  insert: (slot: number) => Promise<boolean>,
): Promise<number | null> {
  for (let attempt = 0; attempt <= MAX_INSTALLATIONS; attempt += 1) {
    const taken = new Set(await used())
    const slot = Array.from({ length: MAX_INSTALLATIONS }, (_, i) => i).find((s) => !taken.has(s))

    if (slot === undefined) return null
    if (await insert(slot)) return slot
  }

  return null
}

const isDuplicateKey = (error: unknown) => (error as { code?: unknown }).code === 11000

const installations = () =>
  db().collection<DeviceAppInstallation>('mexerica_device_app_installations')

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= installations()
    .createIndex({ userId: 1, slot: 1 }, { unique: true })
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
        const found = await installations().findOne({ _id: wanted.id, userId })

        if (found && credentialMatches(found, wanted.credential)) {
          const kept = await installations().findOneAndUpdate(
            { _id: found._id, userId, credentialHash: found.credentialHash },
            { $set: { ...fields, lastSeenAt: now } },
            { returnDocument: 'after' },
          )

          if (kept) return { install: kept }
        }
      }
      const credential = newInstallationCredential()
      const base = {
        _id: newInstallationId(),
        userId,
        platform: 'ios' as const,
        ...fields,
        credentialHash: hashInstallationCredential(credential),
        credentialExpiresAt: credentialDeadline(now),
        createdAt: now,
        lastSeenAt: now,
      }
      const slot = await placeInFreeSlot(
        async () =>
          (
            await installations()
              .find({ userId }, { projection: { slot: 1 } })
              .toArray()
          ).map((row) => row.slot),
        async (free) => {
          try {
            await installations().insertOne({ ...base, slot: free })

            return true
          } catch (error) {
            if (isDuplicateKey(error)) return false
            throw error
          }
        },
      )

      return slot === null ? null : { install: { ...base, slot }, credential }
    },
    touch: async (userId, id, now) => {
      await installations().updateOne(
        { _id: id, userId, lastSeenAt: { $lt: new Date(now.getTime() - 30_000) } },
        { $set: { lastSeenAt: now } },
      )
    },
    rotate: async (userId, id, oldHash, now) => {
      const credential = newInstallationCredential()
      const install = await installations().findOneAndUpdate(
        {
          _id: id,
          userId,
          credentialHash: oldHash,
          $expr: { $gt: ['$credentialExpiresAt', '$$NOW'] },
        },
        {
          $set: {
            credentialHash: hashInstallationCredential(credential),
            credentialExpiresAt: credentialDeadline(now),
          },
        },
        { returnDocument: 'after' },
      )

      return install ? { install, credential } : null
    },
    setExpiry: async (userId, id, oldHash, expiresAt) => {
      await installations().updateOne(
        { _id: id, userId, credentialHash: oldHash, credentialExpiresAt: { $exists: false } },
        { $set: { credentialExpiresAt: expiresAt } },
      )
    },
    revoke: async (userId, id) =>
      (await installations().deleteOne({ _id: id, userId })).deletedCount === 1,
    revokeExpired: async (userId, id, seen, now) =>
      (
        await installations().deleteOne({
          _id: id,
          userId,
          credentialHash: seen.hash,
          credentialExpiresAt: { $eq: seen.expiresAt, $lte: now },
        })
      ).deletedCount === 1,
  }
}
