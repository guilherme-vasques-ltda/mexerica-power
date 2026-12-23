import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import { MAX_CONSENT_USES } from './ledger'

import type { Ledger, Receipt } from './ledger'
import type { Collection } from 'mongodb'

export const planStatusReceipts = () =>
  db().collection<Receipt>('mexerica_plan_status_approvals', {
    readPreference: 'primary',
    writeConcern: { w: 'majority' },
  })

function duplicate(error: unknown) {
  return error instanceof MongoServerError && error.code === 11000
}

export function mongoLedger(given?: Collection<Receipt>): Ledger {
  const collection = () => given ?? planStatusReceipts()
  let ready: Promise<unknown> | undefined

  function indexes() {
    ready ??= Promise.all([
      collection().createIndex({ requestKey: 1 }, { unique: true }),
      collection().createIndex({ activeKey: 1 }, { unique: true, sparse: true }),
      collection().createIndex({ 'uses.key': 1 }, { unique: true, sparse: true }),
      collection().createIndex({ 'uses.turn': 1 }, { sparse: true }),
      collection().createIndex({
        'scope.teamId': 1,
        'scope.userId': 1,
        'scope.botId': 1,
        expiresAt: -1,
      }),
      collection().createIndex({ deleteAt: 1 }, { expireAfterSeconds: 0 }),
    ]).catch((error: unknown) => {
      ready = undefined
      throw error
    })

    return ready
  }

  return {
    async insert(row) {
      await indexes()
      try {
        return (await collection().insertOne(row)).acknowledged
      } catch (error) {
        if (duplicate(error)) return false
        throw error
      }
    },
    async clearInactive(scopeKey, now) {
      await indexes()
      const result = await collection().updateOne(
        {
          activeKey: scopeKey,
          $or: [
            { expiresAt: { $lte: now } },
            { [`uses.${String(MAX_CONSENT_USES - 1)}`]: { $exists: true } },
          ],
        },
        { $unset: { activeKey: '' }, $inc: { version: 1 } },
      )

      if (!result.acknowledged) throw new Error('Consent update was not acknowledged')
    },
    async get(id) {
      await indexes()

      return collection().findOne({ _id: id })
    },
    async byUse(key) {
      await indexes()

      return collection().findOne({ 'uses.key': key })
    },
    async reservedIn(turn, now) {
      await indexes()

      return collection()
        .find({
          uses: {
            $elemMatch: { turn, startedAt: { $exists: false }, reservedUntil: { $gt: now } },
          },
        })
        .toArray()
    },
    async standing({ teamId, userId, botId, now, scopeKey }) {
      await indexes()

      return collection()
        .find({
          'scope.teamId': teamId,
          'scope.userId': userId,
          'scope.botId': botId,
          answer: 'sevenDays',
          expiresAt: { $gt: now },
          revokedAt: { $exists: false },
          activeKey: scopeKey ?? { $exists: true },
        })
        .sort({ expiresAt: -1, _id: 1 })
        .toArray()
    },
    async replace(before, after) {
      await indexes()
      try {
        const result = await collection().replaceOne(
          { _id: before._id, version: before.version },
          after,
        )

        return result.acknowledged && result.modifiedCount === 1
      } catch (error) {
        if (duplicate(error)) return false
        throw error
      }
    },
  }
}
