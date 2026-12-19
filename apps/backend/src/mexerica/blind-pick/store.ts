import { db } from '@/lib/db'

import type { BlindPickActor, BlindPickDoc } from './blind-pick'

const blindPicks = () => db().collection<BlindPickDoc>('mexerica_blind_picks')

let indexes: Promise<unknown> | undefined

export function setupBlindPicks(): Promise<unknown> {
  indexes ??= blindPicks()
    .createIndex({ teamId: 1, userId: 1, sourceSessionId: 1, createdAt: -1 })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export async function insertBlindPick(doc: BlindPickDoc): Promise<void> {
  await setupBlindPicks()
  await blindPicks().insertOne(doc)
}

export async function findBlindPickById(
  actor: BlindPickActor,
  id: string,
): Promise<BlindPickDoc | null> {
  await setupBlindPicks()

  return blindPicks().findOne({ _id: id, teamId: actor.teamId, userId: actor.userId })
}

export async function listBlindPicks(
  actor: BlindPickActor,
  sourceSessionId?: string,
  limit = 20,
): Promise<BlindPickDoc[]> {
  await setupBlindPicks()
  const bounded = Math.max(1, Math.min(50, Math.floor(limit)))

  return blindPicks()
    .find({
      teamId: actor.teamId,
      userId: actor.userId,
      ...(sourceSessionId ? { sourceSessionId } : {}),
    })
    .sort({ createdAt: -1 })
    .limit(bounded)
    .toArray()
}

export async function commitBlindPick(actor: BlindPickActor, doc: BlindPickDoc): Promise<boolean> {
  await setupBlindPicks()
  const result = await blindPicks().updateOne(
    { _id: doc._id, teamId: actor.teamId, userId: actor.userId, status: 'open' },
    {
      $set: {
        status: doc.status,
        choice: doc.choice,
        checks: doc.checks,
        ...(doc.note ? { note: doc.note } : {}),
        revealedAt: doc.revealedAt,
        updatedAt: doc.updatedAt,
        revision: doc.revision,
      },
    },
  )

  return result.matchedCount === 1
}
