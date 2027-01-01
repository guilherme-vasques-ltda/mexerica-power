import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { countedUpsert } from '@/mexerica/counted-upsert'

import type { Fact } from './fact'
import type { PageReadingPin, PinnedPageReading } from '@/mexerica/research/pinned-page'
import type { ClientSession } from 'mongodb'

export type WatchOwner = { teamId: string; userId: string }
type WatchReceipt = Pick<PinnedPageReading, 'checkedAt' | 'calls' | 'usageUnknown'>
export type WatchCheck = WatchReceipt & { status: 'observed' | 'unavailable' }
export type SourceWatch = WatchOwner & {
  _id: string
  botId: string
  documentIds: string[]
  context: string
  pin: PageReadingPin
  revision: string
  createdAt: Date
  last?: WatchCheck
  latest?: Fact & { checkedAt: string }
  previous: string[]
  pending?: { id: string; at: Date }
}

export const sourceWatches = () => db().collection<SourceWatch>('mexerica_drive_source_watches')

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    sourceWatches().createIndex({ userId: 1, teamId: 1, createdAt: -1 }),
    sourceWatches().createIndex({ botId: 1 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const fence = ({ _id, revision, teamId, userId }: SourceWatch) => ({
  _id,
  revision,
  teamId,
  userId,
})

export const mongoSourceWatches = {
  get: (owner: WatchOwner, _id: string) => sourceWatches().findOne({ ...owner, _id }),
  list: (owner: WatchOwner) => sourceWatches().find(owner).sort({ createdAt: -1 }).toArray(),
  async create(watch: SourceWatch) {
    await ready()
    let created = false

    await countedUpsert(async () => {
      const result = await sourceWatches().updateOne(
        { _id: watch._id },
        { $setOnInsert: watch },
        { upsert: true },
      )

      created = result.upsertedCount === 1
    })

    return created
  },
  async claim(watch: SourceWatch, pending: NonNullable<SourceWatch['pending']>) {
    const result = await sourceWatches().updateOne(
      { ...fence(watch), pending: { $exists: false } },
      { $set: { pending } },
    )

    return result.modifiedCount === 1
  },
  async complete(
    watch: SourceWatch,
    id: string,
    settled: Pick<SourceWatch, 'last' | 'previous' | 'latest'>,
  ) {
    await sourceWatches().updateOne(
      { ...fence(watch), 'pending.id': id },
      {
        $set: {
          revision: randomUUID(),
          last: settled.last,
          previous: settled.previous,
          ...(settled.latest && { latest: settled.latest }),
        },
        $unset: { pending: '' },
      },
    )
  },
  async reserveApproval(watch: SourceWatch, session: ClientSession) {
    const result = await sourceWatches().updateOne(
      { ...fence(watch), pending: { $exists: false }, 'last.status': 'observed' },
      { $set: { revision: randomUUID() } },
      { session },
    )

    return result.modifiedCount === 1
  },
  async stop(owner: WatchOwner, _id: string) {
    await sourceWatches().deleteOne({ ...owner, _id })
  },
}

export type SourceWatchStore = typeof mongoSourceWatches
