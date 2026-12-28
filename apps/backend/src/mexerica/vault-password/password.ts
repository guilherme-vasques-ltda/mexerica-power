// Setting, changing and reading the Vault password (MEP-1017). Only a device already in the Vault
// sets it (`assertVaultHolder`), from what it sealed itself; the server checks sizes and who asks,
// never the seal, which it cannot open.
import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { devices, exclusive } from '@/lib/vault'
import { assertVaultHolder } from '@/mexerica/vault-approval/approval'

import { passwordView, passwords, recoveryWraps } from './store'
import { wrapsToKeep } from './wraps'

import type { Endorsement, KdfParams, VaultPasswordDoc } from './store'
import type { WrapRef, WrapWrite } from './wraps'

export type PasswordWrite = {
  kind: VaultPasswordDoc['kind']
  kdf: KdfParams
  salt: string
  publicKey: string
  sealed: string
  /** The password's id as the writer read it, null when there was none. */
  previous: string | null
  endorsements: Endorsement[]
  /** With a new Vault key: the old key's wraps, wrapped again for the new one by their writer. */
  wraps?: WrapWrite[]
  /** With a new Vault key: the wraps the old key did not open, so they reach nothing. */
  unopened?: WrapRef[]
}

const changed = () =>
  new AppError(409, 'vault_password_changed', 'The Vault password changed on another device')

async function enrolledIds(userId: string) {
  const docs = await devices()
    .find({ userId, state: 'enrolled' }, { projection: { _id: 1 } })
    .toArray()

  return new Set(docs.map((doc) => doc._id))
}

/** Endorsements for enrolled devices, one each; the last one given for a device wins. */
async function checkEndorsements(userId: string, given: Endorsement[]) {
  const enrolled = await enrolledIds(userId)
  const byDevice = new Map<string, Endorsement>()

  for (const one of given) {
    if (!enrolled.has(one.deviceId))
      throw new AppError(409, 'vault_devices_changed', 'Endorse enrolled devices only')
    byDevice.set(one.deviceId, one)
  }

  return byDevice
}

/** The Vault password, with endorsements only for devices still enrolled; null when none is set. */
export async function getVaultPassword(userId: string) {
  const doc = await passwords().findOne({ userId })

  if (!doc) return null
  const enrolled = await enrolledIds(userId)

  return passwordView({
    ...doc,
    endorsements: doc.endorsements.filter((one) => enrolled.has(one.deviceId)),
  })
}

/**
 * Sets the password, or changes it: the same Vault key sealed again keeps its wraps and
 * endorsements; a new Vault key drops the endorsements and puts the wraps its writer sent in place
 * of the old ones, all at once. It is refused while the old key still opens something the writer
 * neither reads nor sent (`wrapsToKeep`): an older app sends none.
 */
export function putVaultPassword(
  userId: string,
  sessionId: string | undefined,
  write: PasswordWrite,
) {
  return exclusive(userId, async () => {
    const holders = await assertVaultHolder(userId, sessionId)
    const current = await passwords().findOne({ userId })

    if ((current?._id ?? null) !== write.previous) throw changed()
    const given = await checkEndorsements(userId, write.endorsements)
    const sameKey = current?.publicKey === write.publicKey
    const moved =
      current && !sameKey ? await wrapsToKeep(userId, holders, current.publicKey, write) : []
    const kept = sameKey ? current.endorsements.filter((one) => !given.has(one.deviceId)) : []
    const now = new Date()
    const doc: VaultPasswordDoc = {
      _id: randomUUID(),
      userId,
      version: 1,
      kind: write.kind,
      kdf: write.kdf,
      salt: write.salt,
      publicKey: write.publicKey,
      sealed: write.sealed,
      endorsements: [...kept, ...given.values()],
      createdAt: sameKey ? current.createdAt : now,
      updatedAt: now,
    }

    await withTransaction(async (session) => {
      if (current) await passwords().deleteOne({ _id: current._id, userId }, { session })
      await passwords().insertOne(doc, { session })
      if (moved.length)
        await recoveryWraps().bulkWrite(
          moved.map(({ _id, wrapped }) => ({
            updateOne: {
              filter: { _id, userId },
              update: { $set: { publicKey: write.publicKey, wrapped, updatedAt: now } },
            },
          })),
          { session },
        )
      if (!sameKey)
        await recoveryWraps().deleteMany(
          { userId, publicKey: { $ne: write.publicKey } },
          { session },
        )
    })

    return passwordView(doc)
  })
}

/** A device that holds the Vault key endorses an enrolled device, itself or another. */
export function endorseVaultDevice(
  userId: string,
  sessionId: string | undefined,
  publicKey: string,
  endorsement: Endorsement,
) {
  return exclusive(userId, async () => {
    await assertVaultHolder(userId, sessionId)
    await checkEndorsements(userId, [endorsement])
    const current = await passwords().findOne({ userId }, { projection: { publicKey: 1 } })

    if (current?.publicKey !== publicKey) throw changed()
    await passwords().updateOne(
      { _id: current._id, userId },
      { $pull: { endorsements: { deviceId: endorsement.deviceId } } },
    )
    await passwords().updateOne(
      { _id: current._id, userId },
      { $push: { endorsements: endorsement }, $set: { updatedAt: new Date() } },
    )
  })
}
