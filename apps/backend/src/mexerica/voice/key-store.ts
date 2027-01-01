import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import type { KeyProvider, StoredVoiceKey, VoiceKeyStatus, VoiceKeyStore } from './keys'

type KeyDoc = Omit<StoredVoiceKey, 'userId'> & { userId: ObjectId; createdAt: Date }
type Counter = { _id: string; count: number; expiresAt: Date }

const indexes = new Map<string, Promise<unknown>>()

const fromDoc = ({
  userId,
  provider,
  secret,
  revision,
  last4,
  status,
  checkedAt,
  updatedAt,
}: KeyDoc): StoredVoiceKey => ({
  userId: userId.toHexString(),
  provider,
  secret,
  revision,
  last4,
  status,
  checkedAt,
  updatedAt,
})

/** The sealed voice keys; the key rotation re-seals them with the personal credentials' key. */
export const voiceKeyCollection = () => db().collection<KeyDoc>('mexerica_voice_keys')

/**
 * The sealed transcription keys, apart from the voice keys so a server that predates them never
 * lists one as a voice key; the same sealer, rotation and deletion apply.
 */
export const transcriptionKeyCollection = () =>
  db().collection<KeyDoc>('mexerica_transcription_keys')

/** Every voice and transcription key of a person, on account deletion. */
export async function deleteAllVoiceKeys(userId: string): Promise<void> {
  await voiceKeyCollection().deleteMany({ userId: new ObjectId(userId) })
  await transcriptionKeyCollection().deleteMany({ userId: new ObjectId(userId) })
}

/** Whether the person asked to delete the account; their keys must not outlive the request. */
export async function accountDeletionPending(userId: string): Promise<boolean> {
  const request = await db()
    .collection<{ _id: string; status: string }>('account_deletion_requests')
    .findOne({ _id: userId, status: { $ne: 'completed' } })

  return request !== null
}

/**
 * Whether the person ever asked to delete the account, finished or not: a key saved while the
 * request ran must never outlive it.
 */
export async function accountDeletionRequested(userId: string): Promise<boolean> {
  const request = await db()
    .collection<{ _id: string }>('account_deletion_requests')
    .findOne({ _id: userId }, { projection: { _id: 1 } })

  return request !== null
}

/** Of these people, the ones who ever asked to delete the account, in one query. */
export async function accountsWithDeletionRequested(userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set()
  const requests = await db()
    .collection<{ _id: string }>('account_deletion_requests')
    .find({ _id: { $in: [...new Set(userIds)] } }, { projection: { _id: 1 } })
    .toArray()

  return new Set(requests.map((request) => request._id))
}

/** One sealed key per person and provider, in a collection of Mexerica's own. */
export function mongoVoiceKeyStore(keys = voiceKeyCollection): VoiceKeyStore {
  const counters = keyCheckCounters
  const ready = () => {
    const name = keys().collectionName
    let built = indexes.get(name)

    if (!built) {
      built = Promise.all([
        keys().createIndex({ userId: 1, provider: 1 }, { unique: true }),
        counters().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]).catch((error: unknown) => {
        indexes.delete(name)
        throw error
      })
      indexes.set(name, built)
    }

    return built
  }
  const owner = (userId: string, provider: KeyProvider) => ({
    userId: new ObjectId(userId),
    provider,
  })

  return {
    async list(userId) {
      await ready()

      return (
        await keys()
          .find({ userId: new ObjectId(userId) })
          .toArray()
      ).map(fromDoc)
    },
    async get(userId, provider) {
      await ready()
      const doc = await keys().findOne(owner(userId, provider))

      return doc ? fromDoc(doc) : null
    },
    async put(entry) {
      await ready()
      await keys().updateOne(
        owner(entry.userId, entry.provider),
        {
          $set: {
            secret: entry.secret,
            revision: entry.revision,
            last4: entry.last4,
            status: entry.status,
            checkedAt: entry.checkedAt,
            updatedAt: entry.updatedAt,
          },
          $setOnInsert: { createdAt: entry.updatedAt },
        },
        { upsert: true },
      )
    },
    async mark(userId, provider, revision, status: VoiceKeyStatus, at) {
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
  }
}

/** The counters behind every per-person check budget; each window expires on its own. */
export const keyCheckCounters = () => db().collection<Counter>('mexerica_voice_counters')

/** Whether the current window still has room, without using any of it. */
export async function keyCheckLeft(
  bucket: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const window = Math.floor(Date.now() / windowMs)
  const counted = await keyCheckCounters().findOne({ _id: `${bucket}:${window}` })

  return (counted?.count ?? 0) < limit
}

/** One more use of a per-person budget in the current window; false once it is spent. */
export async function reserveKeyCheck(
  bucket: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const window = Math.floor(Date.now() / windowMs)

  try {
    const counted = await keyCheckCounters().findOneAndUpdate(
      { _id: `${bucket}:${window}`, count: { $lt: limit } },
      {
        $inc: { count: 1 },
        $setOnInsert: { expiresAt: new Date((window + 2) * windowMs) },
      },
      { upsert: true, returnDocument: 'after' },
    )

    return counted !== null
  } catch (error) {
    if ((error as { code?: unknown }).code === 11000) return false
    throw error
  }
}

/** True for one caller only until `keptMs` pass. Unlike a budget, it has no window to roll over. */
export async function claimOnce(id: string, keptMs: number): Promise<boolean> {
  try {
    await keyCheckCounters().insertOne({
      _id: id,
      count: 1,
      expiresAt: new Date(Date.now() + keptMs),
    })

    return true
  } catch (error) {
    if ((error as { code?: unknown }).code === 11000) return false
    throw error
  }
}
