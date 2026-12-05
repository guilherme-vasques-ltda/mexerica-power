import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import {
  keyCheckCounters,
  reserveKeyCheck,
  transcriptionKeyCollection,
} from '@/mexerica/voice/key-store'

import type { KeyProvider, StagedKeyStore, StoredVoiceKey } from '@/mexerica/voice/keys'

type KeyDoc = Omit<StoredVoiceKey, 'userId'> & {
  userId: ObjectId
  createdAt: Date
  /** A candidate nobody reads until it is confirmed; the database drops it at `expiresAt`. */
  pending?: true
  expiresAt?: Date
}

let indexes: Promise<unknown> | undefined

const keys = () => db().collection<KeyDoc>(transcriptionKeyCollection().collectionName)

const fromDoc = (doc: KeyDoc): StoredVoiceKey => ({
  userId: doc.userId.toHexString(),
  provider: doc.provider,
  secret: doc.secret,
  revision: doc.revision,
  last4: doc.last4,
  status: doc.status,
  checkedAt: doc.checkedAt,
  updatedAt: doc.updatedAt,
})

/**
 * The sealed transcription keys. Each saved key is its own document: a replacement is written as a
 * candidate beside the key in use and only becomes the saved key by one atomic update of itself,
 * so an interrupted save keeps the previous key and an account deletion (which removes every
 * document of the person) leaves nothing a late confirmation could bring back.
 */
export function mongoTranscriptionKeyStore(): StagedKeyStore {
  const ready = () => {
    indexes ??= Promise.all([
      keys().createIndex({ userId: 1, provider: 1, revision: 1 }, { unique: true }),
      keys().createIndex({ userId: 1, provider: 1, updatedAt: -1 }),
      keys().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      keyCheckCounters().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]).catch((error: unknown) => {
      indexes = undefined
      throw error
    })

    return indexes
  }
  const owner = (userId: string, provider: KeyProvider) => ({
    userId: new ObjectId(userId),
    provider,
  })
  const saved = { pending: { $ne: true as const } }
  const fields = (entry: StoredVoiceKey) => ({
    ...owner(entry.userId, entry.provider),
    secret: entry.secret,
    revision: entry.revision,
    last4: entry.last4,
    status: entry.status,
    checkedAt: entry.checkedAt,
    updatedAt: entry.updatedAt,
    createdAt: entry.updatedAt,
  })
  const current = async (userId: string, provider: KeyProvider) => {
    await ready()

    return keys().findOne(
      { ...owner(userId, provider), ...saved },
      { sort: { updatedAt: -1, _id: -1 } },
    )
  }
  /** Older saved keys go once a newer one is confirmed; until then the newest one wins. */
  const dropOlder = (entry: { userId: string; provider: KeyProvider }, keep: KeyDoc) =>
    keys().deleteMany({
      ...owner(entry.userId, entry.provider),
      ...saved,
      revision: { $ne: keep.revision },
      updatedAt: { $lte: keep.updatedAt },
    })

  return {
    async list(userId) {
      const doc = await current(userId, 'mamute')

      return doc ? [fromDoc(doc)] : []
    },
    async get(userId, provider) {
      const doc = await current(userId, provider)

      return doc ? fromDoc(doc) : null
    },
    async put(entry) {
      await ready()
      const doc = fields(entry)

      await keys().insertOne(doc)
      await dropOlder(entry, doc)
    },
    async stage(entry, expiresAt) {
      await ready()
      await keys().insertOne({ ...fields(entry), pending: true, expiresAt })
    },
    async confirm(userId, provider, revision) {
      await ready()
      const doc = await keys().findOneAndUpdate(
        { ...owner(userId, provider), revision, pending: true },
        { $unset: { pending: '', expiresAt: '' } },
        { returnDocument: 'after' },
      )

      if (!doc) return false
      await dropOlder({ userId, provider }, doc)

      return true
    },
    async mark(userId, provider, revision, status, at) {
      const doc = await current(userId, provider)

      if (doc?.revision !== revision) return false
      const res = await keys().updateOne(
        { ...owner(userId, provider), revision, ...saved },
        { $set: { status, checkedAt: at } },
      )

      return res.matchedCount === 1
    },
    async remove(userId, provider) {
      await ready()

      return (await keys().deleteMany(owner(userId, provider))).deletedCount > 0
    },
    async reserve(bucket, limit, windowMs) {
      await ready()

      return reserveKeyCheck(bucket, limit, windowMs)
    },
  }
}
