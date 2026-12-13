// The files typed Vault documents hold (MEP-561), sealed on the person's device under a key of
// their own that only the entry body names. A file is uploaded first, then the entry write lists
// it: that attaches it to the entry and drops what the entry no longer lists. A file no entry took
// within a day goes in the sweep. Kept in MongoDB, at most 10 MiB each, so a self-hosted server
// needs nothing new and a deletion takes the file with its entry.
import { Binary } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { Collection } from 'mongodb'

/** 10 MiB of file, with the nonce and tag around it. */
export const MAX_SEALED_FILE_BYTES = 10 * 1024 * 1024 + 28
export const MAX_FILES = 200
export const MAX_TOTAL_FILE_BYTES = 500 * 1024 * 1024
/** How long an uploaded file waits for the entry that lists it. */
export const PENDING_FILE_MS = 24 * 60 * 60 * 1000

export type VaultFileDoc = {
  _id: string
  userId: string
  size: number
  data: Binary
  /** The entry that lists it; null while it waits for one. */
  entryId: string | null
  createdAt: Date
}

export const files = (): Collection<VaultFileDoc> => db().collection('mexerica_vault_files')

export async function setupVaultFileIndexes(): Promise<void> {
  await Promise.all([
    files().createIndex({ userId: 1, entryId: 1 }),
    files().createIndex({ entryId: 1, createdAt: 1 }),
  ])
}

/** Stores a sealed file under the id its device picked; an id already taken is refused. */
export async function putVaultFile(userId: string, id: string, bytes: Uint8Array) {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_SEALED_FILE_BYTES)
    throw new AppError(413, 'vault_file_too_large', 'A Vault file holds at most 10 MiB')
  const [held] = await files()
    .aggregate<{ count: number; bytes: number }>([
      { $match: { userId } },
      { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: '$size' } } },
    ])
    .toArray()

  if (
    (held?.count ?? 0) >= MAX_FILES ||
    (held?.bytes ?? 0) + bytes.byteLength > MAX_TOTAL_FILE_BYTES
  )
    throw new AppError(409, 'vault_file_limit', 'This vault holds as many files as it can')
  try {
    await files().insertOne({
      _id: id,
      userId,
      size: bytes.byteLength,
      data: new Binary(Buffer.from(bytes)),
      entryId: null,
      createdAt: new Date(),
    })
  } catch {
    throw new AppError(409, 'vault_file_exists', 'This file id is taken')
  }

  return { id, size: bytes.byteLength }
}

export async function getVaultFile(userId: string, id: string): Promise<Uint8Array> {
  const doc = await files().findOne({ _id: id, userId })

  if (!doc) throw new AppError(404, 'not_found', 'File not found')

  return doc.data.buffer
}

/** Refuses an entry write listing a file that is not this person's, or another entry's. */
export async function checkEntryFiles(userId: string, entryId: string, listed: string[]) {
  if (new Set(listed).size !== listed.length)
    throw new AppError(400, 'invalid_request', 'A file is listed twice')
  const found = await files().countDocuments({
    _id: { $in: listed },
    userId,
    entryId: { $in: [null, entryId] },
  })

  if (found !== listed.length)
    throw new AppError(409, 'vault_file_missing', 'Upload the file before saving the entry')
}

/** Attaches the files an entry lists, and drops the ones it listed before and no longer does. */
export async function attachEntryFiles(userId: string, entryId: string, listed: string[]) {
  await files().deleteMany({ userId, entryId, _id: { $nin: listed } })
  if (listed.length)
    await files().updateMany({ userId, _id: { $in: listed } }, { $set: { entryId } })
}

export const dropEntryFiles = (userId: string, entryId: string) =>
  files().deleteMany({ userId, entryId })

export const eraseVaultFiles = (userId: string) => files().deleteMany({ userId })

/** Files no entry took within PENDING_FILE_MS: an upload whose entry was never saved. */
export const sweepPendingFiles = (now = new Date()) =>
  files().deleteMany({
    entryId: null,
    createdAt: { $lt: new Date(now.getTime() - PENDING_FILE_MS) },
  })
