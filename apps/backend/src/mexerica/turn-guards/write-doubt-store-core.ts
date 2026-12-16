import { db } from '@/lib/db'

import {
  CLOSED_TTL_MS,
  DOUBT_TTL_MS,
  MAX_DOUBTS_PER_SESSION,
  WRITE_STEP_GUARDS_COLLECTION,
} from './write-doubt-types'

import type { WriteDoubtSummary, WriteStepGuardDoc } from './write-doubt-types'
import type { Collection } from 'mongodb'

export type WriteStepInput = {
  teamId: string
  sessionId: string
  toolCallId: string
  turnKey: string
  canonicalTool: string
  displayName: string
  toolKind?: string
  inputHash: string
  argSummary: string
  now?: Date
}

export type WriteStepGuardCollection = Pick<
  Collection<WriteStepGuardDoc>,
  'createIndex' | 'findOne' | 'updateOne' | 'updateMany' | 'countDocuments' | 'find'
>

export const writeStepGuards = (): Collection<WriteStepGuardDoc> =>
  db().collection<WriteStepGuardDoc>(WRITE_STEP_GUARDS_COLLECTION)

export function isDatabaseDisconnectedError(err: unknown): boolean {
  return err instanceof Error && err.message.includes('Database not connected')
}

export const closedExpiry = (now: Date) => new Date(now.getTime() + CLOSED_TTL_MS)
export const doubtExpiry = (now: Date) => new Date(now.getTime() + DOUBT_TTL_MS)

export function toDoubtSummary(doc: WriteStepGuardDoc): WriteDoubtSummary {
  return {
    id: doc._id ? doc._id.toHexString() : doc.toolCallId,
    canonicalTool: doc.canonicalTool,
    displayName: doc.displayName,
    ...(doc.toolKind ? { toolKind: doc.toolKind } : {}),
    inputHash: doc.inputHash,
    argSummary: doc.argSummary,
    startedAt: doc.startedAt,
    doubtReason: doc.doubtReason ?? 'error',
    doubtedAt: doc.doubtedAt ?? doc.updatedAt,
    ...(doc.readVerifiedInTurnKey ? { readVerifiedInTurnKey: doc.readVerifiedInTurnKey } : {}),
  }
}

export async function enforceDoubtCap(
  teamId: string,
  sessionId: string,
  now: Date,
  col: WriteStepGuardCollection,
): Promise<void> {
  const active = await col
    .find({ teamId, sessionId, state: 'doubt' })
    .sort({ doubtedAt: -1, startedAt: -1 })
    .limit(MAX_DOUBTS_PER_SESSION + 32)
    .toArray()

  if (active.length <= MAX_DOUBTS_PER_SESSION) return
  const overflowIds = active.slice(MAX_DOUBTS_PER_SESSION).flatMap((d) => (d._id ? [d._id] : []))

  if (overflowIds.length === 0) return
  await col.updateMany(
    { _id: { $in: overflowIds }, teamId, sessionId, state: 'doubt' },
    {
      $set: {
        state: 'settled',
        settlement: 'expired',
        settledAt: now,
        updatedAt: now,
        expiresAt: closedExpiry(now),
      },
    },
  )
}
