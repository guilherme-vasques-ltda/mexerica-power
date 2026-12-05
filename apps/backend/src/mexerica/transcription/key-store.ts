import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import {
  keyCheckCounters,
  reserveKeyCheck,
  transcriptionKeyCollection,
} from '@/mexerica/voice/key-store'

import type { KeyProvider, StagedKeyStore, StoredVoiceKey } from '@/mexerica/voice/keys'

type Saved = Omit<StoredVoiceKey, 'userId' | 'provider'>

/**
 * One document per person and provider: the saved key at the top level and, while a new one is
 * being saved, the candidate beside it. A document holding only a candidate carries `expiresAt`,
 * so the database drops it if the save never completes.
 */
type KeyDoc = Partial<Saved> & {
  userId: ObjectId
  provider: KeyProvider
  createdAt: Date
  candidate?: Saved & { expiresAt: Date }
  expiresAt?: Date
}

let indexes: Promise<unknown> | undefined

const keys = () => db().collection<KeyDoc>(transcriptionKeyCollection().collectionName)

const SAVED_FIELDS = ['secret', 'revision', 'last4', 'status', 'checkedAt', 'updatedAt'] as const

const saved = (entry: StoredVoiceKey): Saved => ({
  secret: entry.secret,
  revision: entry.revision,
  last4: entry.last4,
  status: entry.status,
  checkedAt: entry.checkedAt,
  updatedAt: entry.updatedAt,
})

const fromDoc = (doc: KeyDoc): StoredVoiceKey => ({
  userId: doc.userId.toHexString(),
  provider: doc.provider,
  secret: doc.secret!,
  revision: doc.revision!,
  last4: doc.last4!,
  status: doc.status!,
  checkedAt: doc.checkedAt!,
  updatedAt: doc.updatedAt!,
})

/**
 * The sealed transcription keys. A new key waits as the candidate, unreadable, while the saved one
 * keeps working; confirming moves it in place by one atomic update of the person's document, which
 * fails if another candidate took its place or if an account deletion removed the document.
 */
export function mongoTranscriptionKeyStore(
  now: () => Date = () => new Date(),
): StagedKeyStore & { sweep(): Promise<void> } {
  const ready = () => {
    indexes ??= Promise.all([
      keys().createIndex({ userId: 1, provider: 1 }, { unique: true }),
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
  const current = async (userId: string, provider: KeyProvider) => {
    await ready()
    // A candidate whose save never completed goes on the next read.
    await keys().updateOne(
      { ...owner(userId, provider), 'candidate.expiresAt': { $lte: now() } },
      { $unset: { candidate: '' } },
    )

    return keys().findOne({ ...owner(userId, provider), revision: { $exists: true } })
  }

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
      await keys().updateOne(
        owner(entry.userId, entry.provider),
        {
          $set: saved(entry),
          $unset: { candidate: '', expiresAt: '' },
          $setOnInsert: { createdAt: entry.updatedAt },
        },
        { upsert: true },
      )
    },
    async stage(entry, expiresAt) {
      await ready()
      // While no key is saved yet, the whole document expires with the latest candidate.
      await keys().updateOne(
        owner(entry.userId, entry.provider),
        [
          {
            $set: {
              candidate: { $literal: { ...saved(entry), expiresAt } },
              createdAt: { $ifNull: ['$createdAt', { $literal: entry.updatedAt }] },
              expiresAt: {
                $cond: [{ $ifNull: ['$revision', false] }, '$$REMOVE', { $literal: expiresAt }],
              },
            },
          },
        ],
        { upsert: true },
      )
    },
    async confirm(userId, provider, revision) {
      await ready()
      const res = await keys().updateOne(
        {
          ...owner(userId, provider),
          'candidate.revision': revision,
          'candidate.expiresAt': { $gt: now() },
        },
        [
          {
            $set: Object.fromEntries(SAVED_FIELDS.map((field) => [field, `$candidate.${field}`])),
          },
          { $unset: ['candidate', 'expiresAt'] },
        ],
      )

      return res.modifiedCount === 1
    },
    async mark(userId, provider, revision, status, at) {
      await ready()
      const res = await keys().updateOne(
        { ...owner(userId, provider), revision },
        { $set: { status, checkedAt: at } },
      )

      return res.matchedCount === 1
    },
    async remove(userId, provider) {
      await ready()

      return (await keys().deleteOne(owner(userId, provider))).deletedCount > 0
    },
    async reserve(bucket, limit, windowMs) {
      await ready()

      return reserveKeyCheck(bucket, limit, windowMs)
    },
    async sweep() {
      await ready()
      await keys().updateMany(
        { 'candidate.expiresAt': { $lte: now() } },
        { $unset: { candidate: '' } },
      )
    },
  }
}

const SWEEP_EVERY_MS = 5 * 60 * 1000

/** Candidates whose save never completed go even when nobody reads the key again. */
export function startCandidateSweep(store: { sweep(): Promise<void> }): () => void {
  const timer = setInterval(() => void store.sweep().catch(() => undefined), SWEEP_EVERY_MS)

  timer.unref()

  return () => clearInterval(timer)
}
