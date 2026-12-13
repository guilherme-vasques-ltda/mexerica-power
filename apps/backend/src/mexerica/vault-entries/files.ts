// The files typed Vault documents hold (MEP-561), sealed on the person's device under a key of
// their own that only the entry body names. A file is uploaded first, then the entry write lists
// it: that attaches it to the entry and drops what the entry no longer lists. A file no entry took
// within a day goes in the sweep. The bytes, opaque to the server, go to the Vault's own durable
// store (fileStore), never MongoDB, which keeps only who owns each file, its size and its entry.
import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { exclusive } from '@/lib/vault'

import { S3BucketProvider } from '../bot-storage/providers/s3'
import { LocalDiskProvider } from '../bot-storage/providers/local'

import type { BotStorageProvider } from '../bot-storage/provider'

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
  /** Where the bytes are: the Vault's folder or bucket, by path or name, as when written. */
  place: { dir: string } | { bucket: string }
  /** False while the bytes are still being written; only a written file is listed or read. */
  ready: boolean
  /** Failed tries to remove the bytes; the sweep stops at MAX_DROP_ATTEMPTS and says so. */
  attempts?: number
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

let opened: { key: string; provider: BotStorageProvider } | undefined

/**
 * The Vault's own durable store: its folder on a persistent volume, or its bucket. Never the
 * Bots' storage, and never a default folder a restart could wipe: with none set, documents are
 * not offered and an upload is refused.
 */
export function fileStore(place = config.mexericaVaultEntries.files): {
  place: VaultFileDoc['place']
  provider: BotStorageProvider
} {
  if (!place)
    throw new AppError(
      503,
      'vault_files_unconfigured',
      'This server keeps no document files: its operator has not set durable storage for them',
    )
  const key = JSON.stringify(place)

  if (opened?.key !== key)
    opened = {
      key,
      provider:
        'dir' in place
          ? new LocalDiskProvider(place.dir)
          : new S3BucketProvider({ kind: 'managed', ...place, lookup: 'system' }),
    }

  return {
    place: 'dir' in place ? { dir: place.dir } : { bucket: place.bucket },
    provider: opened.provider,
  }
}

let store = fileStore

/** For tests: where the bytes go. */
export function useFileStore(next: typeof fileStore) {
  store = next
}

// The file id alone: who owns it is in MongoDB and in the sealing, not in a bucket listing.
const objectKey = (doc: Pick<VaultFileDoc, '_id'>) => `mexerica/v1/vault/files/${doc._id}/sealed`

export const MAX_DROP_ATTEMPTS = 5

/** The store `doc` was written to; a bucket changed since then is not read from by mistake. */
function storeOf(doc: Pick<VaultFileDoc, 'place'>) {
  const current = store()
  const same =
    'dir' in doc.place
      ? 'dir' in current.place && current.place.dir === doc.place.dir
      : 'bucket' in current.place && current.place.bucket === doc.place.bucket

  if (!same) throw new AppError(503, 'vault_file_unavailable', 'This file is not reachable now')

  return current.provider
}

async function dropFiles(filter: Record<string, unknown>) {
  const docs = await files()
    .find(filter, { projection: { _id: 1, userId: 1, place: 1, attempts: 1 } })
    .toArray()

  for (const doc of docs) {
    try {
      await storeOf(doc).remove(objectKey(doc))
      await files().deleteOne({ _id: doc._id })
    } catch {
      // The bytes could not be reached: the record waits for the sweep to try again, a few times.
      const attempts = (doc.attempts ?? 0) + 1

      await files().updateOne(
        { _id: doc._id },
        { $set: { entryId: null, createdAt: new Date(0), attempts } },
      )
      if (attempts === MAX_DROP_ATTEMPTS) logEvent('warn', 'vault_file_unreachable', { attempts })
    }
  }
}

/** Stores a sealed file under the id its device picked; an id already taken is refused. */
export async function putVaultFile(userId: string, id: string, bytes: Uint8Array) {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_SEALED_FILE_BYTES)
    throw new AppError(413, 'vault_file_too_large', 'A Vault file holds at most 10 MiB')

  const { provider, doc } = await exclusive(userId, () => reserveFile(userId, id, bytes.byteLength))

  // Written outside the lock, which a slow 10 MiB upload could outlast; the reserved record
  // already counts against the limits, and only a written file is listed or read.
  try {
    await provider.write(objectKey(doc), new Blob([Buffer.from(bytes)]).stream(), bytes.byteLength)
    await files().updateOne({ _id: id }, { $set: { ready: true } })
  } catch (error) {
    await provider.remove(objectKey(doc)).catch(() => {})
    await files().deleteOne({ _id: id })
    throw error
  }

  return { id, size: bytes.byteLength }
}

/** Under the vault's lock, so uploads at once cannot all pass the limit check together. */
async function reserveFile(userId: string, id: string, size: number) {
  const [held] = await files()
    .aggregate<{ count: number; bytes: number }>([
      { $match: { userId } },
      { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: '$size' } } },
    ])
    .toArray()

  if ((held?.count ?? 0) >= MAX_FILES || (held?.bytes ?? 0) + size > MAX_TOTAL_FILE_BYTES)
    throw new AppError(409, 'vault_file_limit', 'This vault holds as many files as it can')
  const { place, provider } = store()
  const doc: VaultFileDoc = {
    _id: id,
    userId,
    size,
    place,
    ready: false,
    entryId: null,
    createdAt: new Date(),
  }

  // The record first, so a taken id is refused before any bytes are written over another's.
  try {
    await files().insertOne(doc)
  } catch {
    throw new AppError(409, 'vault_file_exists', 'This file id is taken')
  }

  return { provider, doc }
}

export async function getVaultFile(userId: string, id: string): Promise<Uint8Array> {
  const doc = await files().findOne({ _id: id, userId, ready: true })
  const found = doc && (await storeOf(doc).read(objectKey(doc)))

  if (!found) throw new AppError(404, 'not_found', 'File not found')

  return new Uint8Array(await new Response(found.body).arrayBuffer())
}

/** Refuses an entry write listing a file that is not this person's, or another entry's. */
export async function checkEntryFiles(userId: string, entryId: string, listed: string[]) {
  if (new Set(listed).size !== listed.length)
    throw new AppError(400, 'invalid_request', 'A file is listed twice')
  const found = await files().countDocuments({
    _id: { $in: listed },
    userId,
    entryId: { $in: [null, entryId] },
    ready: true,
  })

  if (found !== listed.length)
    throw new AppError(409, 'vault_file_missing', 'Upload the file before saving the entry')
}

/** Attaches the files an entry lists, and drops the ones it listed before and no longer does. */
export async function attachEntryFiles(userId: string, entryId: string, listed: string[]) {
  await dropFiles({ userId, entryId, _id: { $nin: listed } })
  if (listed.length)
    await files().updateMany({ userId, _id: { $in: listed } }, { $set: { entryId } })
}

export const dropEntryFiles = (userId: string, entryId: string) => dropFiles({ userId, entryId })

export const eraseVaultFiles = (userId: string) => dropFiles({ userId })

/**
 * Files no entry took within PENDING_FILE_MS (an upload whose entry was never saved), and files
 * an entry no longer lists or whose entry is gone: what is left when the entry write went through
 * but attaching or dropping its files after it did not.
 */
export async function sweepPendingFiles(now = new Date()) {
  const before = new Date(now.getTime() - PENDING_FILE_MS)

  await dropFiles({
    entryId: null,
    createdAt: { $lt: before },
    attempts: { $not: { $gte: MAX_DROP_ATTEMPTS } },
  })
  const left = await files()
    .aggregate<{ _id: string }>([
      { $match: { entryId: { $ne: null }, createdAt: { $lt: before } } },
      {
        $lookup: {
          from: 'mexerica_vault_entries',
          localField: 'entryId',
          foreignField: '_id',
          as: 'entry',
        },
      },
      {
        $match: {
          $expr: { $not: { $in: ['$_id', { $ifNull: [{ $first: '$entry.files' }, []] }] } },
        },
      },
      { $project: { _id: 1 } },
    ])
    .toArray()

  if (left.length) await dropFiles({ _id: { $in: left.map((doc) => doc._id) } })
}
