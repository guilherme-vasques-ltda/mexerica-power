import { db } from '@/lib/db'
import { countedUpsert } from '@/mexerica/counted-upsert'

import type { ClaimEvidence } from './claim-evidence'
import type { CorrectionDocument } from './correction-document'
import type { PageReadingPin } from './pinned-page'

type Reading = { startedAt: Date; result?: ClaimEvidence }
export type CorrectionAttempt = {
  _id: string
  userId: string
  teamId: string
  botId: string
  document: CorrectionDocument
  claimDigest: string
  pin: PageReadingPin
  first: Reading
  second?: Reading & { claimDigest: string }
  expiresAt: Date
}

export const correctionAttempts = () =>
  db().collection<CorrectionAttempt>('mexerica_research_corrections')

let indexed: Promise<unknown> | undefined

function ready() {
  indexed ??= Promise.all([
    correctionAttempts().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    correctionAttempts().createIndex({ botId: 1 }),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

export function correctionStore() {
  return {
    get: (_id: string) => correctionAttempts().findOne({ _id }),
    async create(row: CorrectionAttempt) {
      await ready()
      let inserted = false

      await countedUpsert(async () => {
        const written = await correctionAttempts().updateOne(
          { _id: row._id },
          { $setOnInsert: row },
          { upsert: true },
        )

        inserted = written.upsertedCount === 1
      })

      return inserted
    },
    async takeSecond(_id: string, claimDigest: string, startedAt: Date) {
      const written = await correctionAttempts().updateOne(
        { _id, second: { $exists: false }, 'first.result.status': 'contradiction' },
        { $set: { second: { claimDigest, startedAt } } },
      )

      return written.modifiedCount === 1
    },
    async finish(_id: string, phase: 'first' | 'second', result: ClaimEvidence) {
      await correctionAttempts().updateOne({ _id }, { $set: { [`${phase}.result`]: result } })
    },
  }
}

export type CorrectionStore = ReturnType<typeof correctionStore>
