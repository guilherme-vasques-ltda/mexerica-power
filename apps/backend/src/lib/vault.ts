// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Nuphos Vault: a user's secrets, encrypted on their own devices. The backend keeps
// public keys, ciphertext and item keys wrapped for the devices an item is shared
// with (#5088), never a private key or plaintext, and keeps every item readable by at
// least one device, so it can always be shared again or rotated.
import { randomUUID } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { exclusive } from '@/lib/vault-lock'
import {
  checkComputerLink,
  requirePersonalReader,
  requireRemainingReader,
} from '@/mexerica/vault-readers'
import * as approval from '@/mexerica/vault-approval/approval'
import { assertLinkable } from '@/mexerica/vault-approval/computer-link'
import * as entries from '@/mexerica/vault-entries/legacy-link'
import { refuseDeletingKept } from '@/mexerica/vault-kept'

import type { ClientSession, Collection } from 'mongodb'

export const MAX_DEVICES = 50
export const MAX_ITEMS = 1000
export { exclusive }

export type VaultDeviceState = 'pending' | 'enrolled'

type VaultDeviceDoc = {
  _id: string
  userId: string
  name: string
  /** X25519, base64. */
  publicKey: string
  state: VaultDeviceState
  createdAt: Date
  enrolledAt?: Date
  /** The computer that added it from afar; it reads with its own device credential. */
  computer?: Computer
  /**
   * Linked by Desktop, which holds this one key for every vault: a CLI computer makes one per
   * person instead, with `nuphos vault keygen --user`.
   */
  desktop?: true
  /** Mexerica: a cloud computer's, for one piece of work: no app lists it or wraps for it again. */
  cloud?: true
}

/** A computer as its device credential names it; matched whole, so in this field order. */
export type Computer = { userId: string; deviceId: string }

/** An item's key, wrapped with HPKE for one device. */
export type VaultKey = { deviceId: string; wrapped: string }

type VaultItemDoc = {
  _id: string
  userId: string
  name: string
  ciphertext: string
  keys: VaultKey[]
  createdAt: Date
  updatedAt: Date
}

export const devices = (): Collection<VaultDeviceDoc> => db().collection('vault_devices')
export const items = (): Collection<VaultItemDoc> => db().collection('vault_items')

export async function setupVaultIndexes(): Promise<void> {
  await Promise.all([
    devices().createIndex({ userId: 1 }),
    items().createIndex({ userId: 1, name: 1 }, { unique: true }),
  ])
}

function deviceView(doc: VaultDeviceDoc) {
  return {
    id: doc._id,
    name: doc.name,
    publicKey: doc.publicKey,
    state: doc.state,
    // Desktop's link on its owner's own device is not a computer that reads on their behalf.
    computer: !!doc.computer && !doc.desktop,
    createdAt: doc.createdAt.toISOString(),
    ...(doc.enrolledAt ? { enrolledAt: doc.enrolledAt.toISOString() } : {}),
    // The computer this device is linked to, when it is one: clients need the true
    // link to tell a bot's own computer from any other enrolled device (MEP-396).
    ...(doc.computer ? { computerLink: doc.computer } : {}),
  }
}

export function itemView(doc: VaultItemDoc) {
  return {
    name: doc.name,
    ciphertext: doc.ciphertext,
    keys: doc.keys,
    updatedAt: doc.updatedAt.toISOString(),
  }
}

/** Whether `given` names some of `allowed`, each at most once. */
export function distinctWithin(given: string[], allowed: string[]): boolean {
  const names = new Set(given)

  return names.size === given.length && given.every((name) => allowed.includes(name))
}

/** Now, or just after `previous`: a write always moves `updatedAt`, which `seen` compares. */
const later = (previous?: Date) => new Date(Math.max(Date.now(), (previous?.getTime() ?? 0) + 1))

async function enrolled(userId: string, session?: ClientSession) {
  return devices().find({ userId, state: 'enrolled' }, { session }).toArray()
}

export async function listVaultDevices(userId: string) {
  const docs = await devices()
    .find({ userId, cloud: { $ne: true } })
    .sort({ createdAt: 1 })
    .toArray()

  return docs.map(deviceView)
}

/** The first device is trusted on first use; later ones wait. A computer holds one key. */
export function addVaultDevice(
  userId: string,
  name: string,
  publicKey: string,
  computer?: Computer,
) {
  return exclusive(userId, async () => {
    if (computer) await checkComputerLink(computer)
    const linked = computer && (await devices().findOne({ userId, computer }))

    if (linked?.publicKey === publicKey) return deviceView(linked)
    if (linked) throw new AppError(409, 'vault_computer_exists', 'This computer has a key here')
    if ((await devices().countDocuments({ userId })) >= MAX_DEVICES)
      throw new AppError(409, 'vault_device_limit', `A vault holds at most ${MAX_DEVICES} devices`)
    const first = (await enrolled(userId)).length === 0 && (await approval.firstAllowed(userId))

    if (first && computer)
      throw new AppError(409, 'vault_not_enrolled', 'Add this device to your vault first')
    const now = new Date()
    const doc: VaultDeviceDoc = {
      _id: randomUUID(),
      userId,
      name,
      publicKey,
      state: first ? 'enrolled' : 'pending',
      createdAt: now,
      ...(first ? { enrolledAt: now } : {}),
      ...(computer ? { computer } : {}),
    }

    await devices().insertOne(doc)

    return deviceView(doc)
  })
}

/**
 * Desktop names the computer it runs on, so what others share with that computer opens with
 * the key it already holds. One device per computer: a link an earlier one had moves to it.
 */
export function linkVaultDevice(userId: string, id: string, deviceId: string) {
  const computer: Computer = { userId, deviceId }

  return exclusive(userId, async () => {
    await assertLinkable(userId, id, deviceId)
    await devices().updateMany(
      { userId, computer, _id: { $ne: id } },
      { $unset: { computer: '', desktop: '' } },
    )
    await devices().updateOne({ _id: id, userId }, { $set: { computer, desktop: true } })
  })
}

/** Approval wraps nothing: a device gets only the items shared with it later. */
export function approveVaultDevice(userId: string, deviceId: string, caller?: approval.Caller) {
  return exclusive(userId, async () => {
    const device = await approval.approvable(userId, deviceId, caller)

    if (!device) throw new AppError(404, 'not_found', 'Device not found')
    if (device.state !== 'pending') {
      throw new AppError(409, 'vault_device_enrolled', 'Device is already enrolled')
    }
    const enrolledAt = new Date()

    await devices().updateOne(
      { _id: deviceId, userId },
      { $set: { state: 'enrolled', enrolledAt } },
    )

    return deviceView({ ...device, state: 'enrolled', enrolledAt })
  })
}

/** Drops a device and its wraps, unless it is the only one an item is shared with. */
export function removeVaultDevice(userId: string, deviceId: string, caller?: approval.Caller) {
  return exclusive(userId, () =>
    withTransaction(async (session) => {
      const removed = await approval.removeChecked(userId, deviceId, caller, session)

      if (!removed.deletedCount) throw new AppError(404, 'not_found', 'Device not found')
      const remaining = await enrolled(userId, session)
      const others = remaining.map((doc) => doc._id)

      if (
        await items().findOne(
          { userId, 'keys.deviceId': { $in: [deviceId], $nin: others } },
          { session },
        )
      )
        throw new AppError(
          409,
          'vault_last_device',
          'Keep a readable copy on another personal device before removing this device.',
        )
      await entries.refuseLastReader(userId, deviceId, others, session)
      await requireRemainingReader(userId, [deviceId], remaining, session)
      await items().updateMany({ userId }, { $pull: { keys: { deviceId } } }, { session })
      await entries.dropEntryKeys(userId, deviceId, session)
    }),
  )
}

/** The devices that are cloud computers', which the person's apps do not know of. */
async function cloudReaders(userId: string): Promise<Set<string>> {
  const docs = await devices()
    .find({ userId, cloud: true }, { projection: { _id: 1 } })
    .toArray()

  return new Set(docs.map((doc) => doc._id))
}

export async function listVaultItems(userId: string) {
  const [docs, cloud] = await Promise.all([
    items()
      .find({ userId })
      .project<VaultItemDoc>({ name: 1, updatedAt: 1, 'keys.deviceId': 1 })
      .sort({ name: 1 })
      .toArray(),
    cloudReaders(userId),
  ])

  return docs.map((doc) => ({
    name: doc.name,
    updatedAt: doc.updatedAt.toISOString(),
    deviceIds: doc.keys.map((key) => key.deviceId).filter((id) => !cloud.has(id)),
  }))
}

export async function getVaultItem(userId: string, name: string) {
  const doc = await items().findOne({ userId, name })

  if (!doc) throw new AppError(404, 'not_found', 'Item not found')
  const cloud = await cloudReaders(userId)

  return itemView({ ...doc, keys: doc.keys.filter((key) => !cloud.has(key.deviceId)) })
}

/** Shares with exactly the devices wrapped for; `seen` (null if new) refuses a stale write. */
export function putVaultItem(
  userId: string,
  name: string,
  ciphertext: string,
  keys: VaultKey[],
  seen: string | null,
) {
  return exclusive(userId, async () => {
    const ids = keys.map((key) => key.deviceId)
    const readers = (await enrolled(userId)).filter((doc) => !doc.cloud)
    const enrolledIds = readers.map((doc) => doc._id)

    if (!distinctWithin(ids, enrolledIds)) {
      throw new AppError(409, 'vault_devices_changed', 'Wrap for enrolled devices, once each')
    }
    await requirePersonalReader(keys, readers)
    const current = await items().findOne({ userId, name })

    if ((current?.updatedAt.toISOString() ?? null) !== seen) {
      throw new AppError(409, 'vault_item_changed', 'The item changed since it was read')
    }
    if (!current && (await entries.countVaultHoldings(userId, items())) >= MAX_ITEMS) {
      throw new AppError(409, 'vault_item_limit', `A vault holds at most ${MAX_ITEMS} items`)
    }
    const now = later(current?.updatedAt)
    const cloud = await cloudReaders(userId)
    // The same value shared otherwise stays open to a cloud computer at work; a new one does not.
    const atWork =
      current?.ciphertext === ciphertext
        ? current.keys.filter((key) => cloud.has(key.deviceId))
        : []
    const doc = await items().findOneAndUpdate(
      { userId, name },
      {
        $set: { ciphertext, keys: [...keys, ...atWork], updatedAt: now },
        $setOnInsert: { _id: randomUUID(), createdAt: now },
      },
      { upsert: true, returnDocument: 'after' },
    )

    return itemView({ ...(doc as VaultItemDoc), keys })
  })
}

export function deleteVaultItem(userId: string, name: string): Promise<void> {
  return exclusive(userId, async () => {
    refuseDeletingKept(name)

    const { deletedCount } = await items().deleteOne({ userId, name })

    if (!deletedCount) throw new AppError(404, 'not_found', 'Item not found')
  })
}
