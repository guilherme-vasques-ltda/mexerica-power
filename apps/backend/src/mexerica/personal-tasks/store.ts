import { createHash, createHmac } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { apply, capacity, emptySnapshot, MAX_RECEIPTS, RECEIPT_WINDOW_MS } from './model'

import type { Operation, RecordState, Result, Snapshot } from './model'

export type Owner = { server: string; teamId: string; userId: string }
export type PersonalTasksRepository = {
  read: (key: string) => Promise<RecordState | null>
  commit: (key: string, previousRev: number | undefined, next: RecordState) => Promise<boolean>
}

function ownerKey({ server, teamId, userId }: Owner) {
  return createHash('sha256')
    .update(JSON.stringify([server, teamId, userId]))
    .digest('hex')
}

const collection = () =>
  db().collection<RecordState & { _id: string }>('mexerica_personal_tasks_v1')

export const mongoPersonalTasks: PersonalTasksRepository = {
  read: (key) =>
    collection().findOne(
      { _id: key },
      { projection: { _id: 0 }, readConcern: { level: 'majority' } },
    ),
  async commit(key, previousRev, next) {
    const writeConcern = { w: 'majority' } as const

    if (previousRev === undefined) {
      try {
        await collection().insertOne({ _id: key, ...next }, { writeConcern })

        return true
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) return false
        throw error
      }
    }

    const result = await collection().replaceOne({ _id: key, revision: previousRev }, next, {
      writeConcern,
    })

    return result.matchedCount === 1
  },
}

const issuedAt = (opId: string) => Number(opId.slice(0, 13))

export function createPersonalTasksService(
  repo: PersonalTasksRepository,
  secret: string,
  clock = Date.now,
) {
  return {
    async snapshot(owner: Owner): Promise<Snapshot> {
      const { items, lists, revision } = (await repo.read(ownerKey(owner))) ?? emptySnapshot()

      return { items, lists, revision }
    },
    async apply(owner: Owner, command: Operation): Promise<Result> {
      const now = clock()
      const earliest = now - RECEIPT_WINDOW_MS
      const issued = issuedAt(command.opId)

      if (issued < earliest || issued > now + 300_000)
        throw new AppError(
          409,
          'personal_tasks_expired',
          'This request expired. Reload and try again.',
        )
      const key = ownerKey(owner)
      const fingerprint = createHmac('sha256', secret)
        .update(key)
        .update(JSON.stringify(command))
        .digest('hex')

      for (let attempt = 0; attempt < 8; attempt += 1) {
        const previous = await repo.read(key)
        const receipts = (previous?.receipts ?? []).filter(
          (receipt) => issuedAt(receipt.opId) >= earliest,
        )
        const existing = receipts.find((receipt) => receipt.opId === command.opId)

        if (existing) {
          if (existing.fingerprint !== fingerprint)
            throw new AppError(
              409,
              'personal_tasks_duplicate',
              'This request ID has already been used.',
            )

          return existing.result
        }
        if (receipts.length >= MAX_RECEIPTS) capacity()

        const next = apply(previous ?? emptySnapshot(), command, now)
        const result = { revision: next.revision }

        receipts.push({ opId: command.opId, fingerprint, result })

        if (await repo.commit(key, previous?.revision, { ...next, receipts })) return result
      }

      throw new AppError(409, 'personal_tasks_busy', 'The list is busy. Retry the same operation.')
    },
  }
}
