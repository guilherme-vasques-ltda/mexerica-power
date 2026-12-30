import { AppError } from '@/lib/errors'

import { actorFor, missing, permissions } from './access'
import { documents } from './storage'

import type { Actor } from './access'
import type { StoredComment } from './comments'
import type { DocumentRow } from './storage'
import type { BotStorageContext } from '../bot-storage/files'
import type { Filter } from 'mongodb'

export type ReviewAccess = { ctx: BotStorageContext; actor: Actor }

export const revision = (row: DocumentRow, version: number) =>
  row.head.version === version ? row.head : row.history.find((v) => v.version === version)

export async function manager(actor: Actor, row: DocumentRow) {
  const live = await actorFor(actor.teamId, actor.userId)
  const rights = await permissions(live)(row)

  if (row.scope === 'bot' || row.archived || !rights?.canManage) return missing()

  return { actor: live, payer: rights.payer }
}

export async function readManaged(actor: Actor, id: string) {
  const row = await documents().findOne({ teamId: actor.teamId, _id: id })

  if (!row) return missing()
  await manager(actor, row)

  return row
}

export const fence = (row: DocumentRow) => ({
  _id: row._id,
  teamId: row.teamId,
  sequence: row.sequence,
  archived: false,
})

/** Documents with a request to decide or to prepare. Each side of the $or has its own index. */
export function waitingRequests(teamId: string): Filter<DocumentRow> {
  const live = { teamId, archived: false, scope: { $ne: 'bot' as const } }

  return {
    $or: [
      { ...live, 'comments.external': 'pending' },
      { ...live, 'comments.adjustment.prepared': false },
    ],
  }
}

/**
 * Who a request waits for: `anyone` who manages the document, or the person who accepted it. An
 * acceptance never passes to someone else, so while that person cannot manage the document the
 * request waits for a new decision.
 */
export function waitsFor(teamId: string) {
  const people = new Map<string, Promise<ReturnType<typeof permissions> | null>>()

  function rightsOf(userId: string) {
    const known =
      people.get(userId) ??
      actorFor(teamId, userId).then(permissions, (error: unknown) => {
        if (error instanceof AppError && error.status === 404) return null
        throw error
      })

    people.set(userId, known)

    return known
  }

  return async (row: DocumentRow, { external, adjustment }: StoredComment) => {
    if (external === 'pending') return 'anyone'
    if (external !== 'accepted' || !adjustment || adjustment.prepared) return null
    const rights = await (await rightsOf(adjustment.ownerId))?.(row)

    return rights?.canManage ? { userId: adjustment.ownerId } : 'anyone'
  }
}
