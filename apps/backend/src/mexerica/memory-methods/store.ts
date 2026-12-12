// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'
import { stale } from '@/mexerica/memory-control/settings'

import type { Owner } from '@/mexerica/memory-control/settings'

export type Proof = { taskId: string; recordId: string; attestedAt: Date }
export type Receipt = { name: string; etag: string; mutationId: string }
export type Decision = Owner & {
  _id: string
  source: 'playbook' | 'personal'
  memoryId: string
  sourceRevision: number
  sourceUpdatedAt?: string
  revision: string
  proofs: Proof[]
  rejectedAt?: Date
  approvedAt?: Date
  skill?: Receipt
}
export const decisions = () => db().collection<Decision>('mexerica_memory_methods')

// A source hash names the initial revision. Random successors also prevent ABA
// when a user withdraws and then approves the very same source again.
export async function save(next: Decision) {
  const { _id, userId, teamId, revision } = next
  const row = { ...next, revision: randomUUID() }

  try {
    const result = await decisions().replaceOne({ _id, userId, teamId, revision }, row, {
      upsert: revision === _id,
    })

    if (!result.matchedCount && !result.upsertedCount) stale()
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) stale()
    throw error
  }

  return row
}
