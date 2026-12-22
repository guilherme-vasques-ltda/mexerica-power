import { ObjectId } from 'mongodb'

import { checkState, DEFAULT_SHELF_LIFE_DAYS, SOON_MS, soonAgeMs } from '../freshness'

import { missing, revise } from './governance'
import { inMemoryPool } from './pool'
import { agentMemories, LIVE_RECORD_FILTER } from './shared'

import type { AgentMemoryRecord, AgentMemoryRecordType } from '../types'
import type { MemoryBatch, MemoryBatchResult } from '@/lib/agent/memory-slots/types-records'
import type { Owner } from '@/mexerica/memory-control/settings'
import type { Filter } from 'mongodb'

const personal = ({ userId, teamId }: Owner) => ({
  scope: 'personal' as const,
  ownerUserId: userId,
  teamId,
  restrictedToSessionId: { $exists: false },
})

/** Live personal memories to check now or soon. Mongo narrows by date; the rule stays in freshness. */
export async function dueMemories(owner: Owner, now = new Date()) {
  const due: Filter<AgentMemoryRecord>[] = Object.entries(DEFAULT_SHELF_LIFE_DAYS).map(
    ([type, days]) => ({
      type: type as AgentMemoryRecordType,
      updatedAt: { $lt: new Date(now.getTime() - soonAgeMs(days)) },
    }),
  )
  const rows = await agentMemories()
    .find(
      {
        ...personal(owner),
        ...LIVE_RECORD_FILTER,
        feedback: { $ne: 'wrong' },
        $or: [...due, { validUntil: { $gt: now, $lte: new Date(now.getTime() + SOON_MS) } }],
      },
      {
        projection: {
          type: 1,
          categories: 1,
          profileSlot: 1,
          updatedAt: 1,
          lastVerifiedAt: 1,
          validUntil: 1,
        },
      },
    )
    .toArray()
  const ids = { stale: [] as ObjectId[], soon: [] as ObjectId[] }

  for (const row of rows) {
    const state = checkState(row, now)

    if (state) ids[state].push(row._id)
  }

  return ids
}

export async function checks(owner: Owner) {
  const { stale, soon } = await dueMemories(owner)

  return { stale: stale.length, soon: soon.length }
}

function changeOf({ action, validUntil }: MemoryBatch) {
  if (action === 'validity') return { action, validUntil: validUntil ?? null } as const
  if (action === 'remove') return { action: 'archive' } as const

  return { action: 'feedback', feedback: 'useful' } as const
}

/** All or nothing on ownership; a memory that changed meanwhile is skipped and reported. */
export async function manageMany(owner: Owner, batch: MemoryBatch): Promise<MemoryBatchResult> {
  if (!batch.items.every(({ id }) => ObjectId.isValid(id))) missing()
  const _id = { $in: batch.items.map(({ id }) => new ObjectId(id)) }
  const change = changeOf(batch)

  return inMemoryPool({ ...owner, scope: 'personal' }, async (session) => {
    const rows = await agentMemories()
      .find(
        { ...personal(owner), _id, forgottenAt: { $exists: false } },
        { session, projection: { revision: 1, disabledAt: 1 } },
      )
      .toArray()

    if (rows.length !== batch.items.length) missing()
    const current = new Map(
      rows.map((row) => [row._id.toHexString(), row.disabledAt ? null : (row.revision ?? 0)]),
    )
    const conflicts: string[] = []

    for (const { id, revision } of batch.items) {
      if (current.get(id.toLowerCase()) === revision)
        await revise(
          { ...owner, scope: 'personal', memoryId: id },
          { ...change, revision },
          session,
        )
      else conflicts.push(id)
    }

    return { done: batch.items.length - conflicts.length, conflicts }
  })
}
