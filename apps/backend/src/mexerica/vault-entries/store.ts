// Typed Vault entries (MEP-561), apart from the legacy items: an item's name is in the clear and
// bound to its cipher, while an entry is a random id, a revision and two sealed blobs (a summary
// with its type and title, and the body). The legacy routes never reach this collection, and
// every write here takes the same vault lock as theirs, so devices and both kinds of item stay
// consistent with each other.

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { MAX_ITEMS, devices, distinctWithin, exclusive, items } from '@/lib/vault'
import { requirePersonalReader } from '@/mexerica/vault-readers'

import { attachEntryFiles, checkEntryFiles, dropEntryFiles } from './files'
import { countVaultHoldings } from './legacy-link'

import type { VaultKey } from '@/lib/vault'
import type { Collection } from 'mongodb'

export type VaultEntryDoc = {
  _id: string
  userId: string
  revision: number
  summary: string
  body: string
  keys: VaultKey[]
  /** A device that held its key left: the next device to open it seals it again. */
  rekey?: boolean
  /** The file ids the body names, as the last write listed them. */
  files?: string[]
  createdAt: Date
  updatedAt: Date
}

export const entries = (): Collection<VaultEntryDoc> => db().collection('mexerica_vault_entries')

export async function setupVaultEntryIndexes(): Promise<void> {
  await entries().createIndex({ userId: 1 })
}

export function entryView(doc: VaultEntryDoc) {
  return {
    id: doc._id,
    revision: doc.revision,
    summary: doc.summary,
    body: doc.body,
    keys: doc.keys,
    rekey: doc.rekey === true,
    updatedAt: doc.updatedAt.toISOString(),
  }
}

const changed: () => never = () => {
  throw new AppError(409, 'vault_entry_changed', 'The entry changed since it was read')
}

/** Every entry of a vault, with its summary and keys and no body. */
export async function listVaultEntries(userId: string) {
  const docs = await entries()
    .find({ userId }, { projection: { body: 0 } })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  return docs.map((doc) => ({
    id: doc._id,
    revision: doc.revision,
    summary: doc.summary,
    keys: doc.keys,
    rekey: doc.rekey === true,
    updatedAt: doc.updatedAt.toISOString(),
  }))
}

export async function getVaultEntry(userId: string, id: string) {
  const doc = await entries().findOne({ _id: id, userId })

  if (!doc) throw new AppError(404, 'not_found', 'Entry not found')

  return entryView(doc)
}

export type EntryWrite = {
  summary: string
  body: string
  keys: VaultKey[]
  revision: number | null
  /** The ids of the sealed files the body names; the server attaches them to the entry. */
  files?: string[]
}

/**
 * Writes an entry for exactly the enrolled devices its key is wrapped for. `revision` is the one
 * the writer read, null for a new entry; any other refuses the write, and a written entry moves
 * to the next revision.
 */
export function putVaultEntry(userId: string, id: string, write: EntryWrite) {
  return exclusive(userId, async () => {
    const readers = await devices().find({ userId, state: 'enrolled' }).toArray()
    const enrolledIds = readers.map((doc) => doc._id)

    if (
      !distinctWithin(
        write.keys.map((key) => key.deviceId),
        enrolledIds,
      )
    )
      throw new AppError(409, 'vault_devices_changed', 'Wrap for enrolled devices, once each')
    await requirePersonalReader(write.keys, readers)
    const current = await entries().findOne({ _id: id }, { projection: { userId: 1, revision: 1 } })

    if (current && current.userId !== userId)
      throw new AppError(404, 'not_found', 'Entry not found')
    if ((current?.revision ?? null) !== write.revision) changed()
    await checkEntryFiles(userId, id, write.files ?? [])
    if (!current) {
      const held = await countVaultHoldings(userId, items())

      if (held >= MAX_ITEMS)
        throw new AppError(409, 'vault_item_limit', `A vault holds at most ${MAX_ITEMS} items`)
    }
    const now = new Date()
    const next = (current?.revision ?? 0) + 1
    // A write seals under a new key, so it settles a pending rekey.
    const fields = {
      summary: write.summary,
      body: write.body,
      keys: write.keys,
      revision: next,
      rekey: false,
      files: write.files ?? [],
    }

    if (current) {
      const done = await entries().findOneAndUpdate(
        { _id: id, userId, revision: current.revision },
        { $set: { ...fields, updatedAt: now } },
        { returnDocument: 'after' },
      )

      if (!done) changed()
      await attachEntryFiles(userId, id, write.files ?? [])

      return entryView(done)
    }
    const doc: VaultEntryDoc = { _id: id, userId, ...fields, createdAt: now, updatedAt: now }

    await entries().insertOne(doc)
    await attachEntryFiles(userId, id, write.files ?? [])

    return entryView(doc)
  })
}

/** Deletes the entry as the writer read it: a newer revision is not deleted unseen. */
export function deleteVaultEntry(userId: string, id: string, revision: number): Promise<void> {
  return exclusive(userId, async () => {
    const current = await entries().findOne({ _id: id, userId }, { projection: { revision: 1 } })

    if (!current) throw new AppError(404, 'not_found', 'Entry not found')
    if (current.revision !== revision) changed()
    await entries().deleteOne({ _id: id, userId, revision })
    await dropEntryFiles(userId, id)
  })
}

export const eraseVaultEntries = (userId: string) => entries().deleteMany({ userId })
