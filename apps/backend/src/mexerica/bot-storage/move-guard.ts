// Whether a move may still write a file where it was headed (MEP-180 S6). The space must still be
// paid by the move's person, and a bucket must still be theirs, connected and the one they chose;
// asked before a copy opens its destination, while it writes, and in the swap itself.
import { headId } from './connections'
import { storageConnectionHeads, storageConnections, storageSpaces } from './store'

import type { StorageMoveItem } from './types'
import type { ClientSession } from 'mongodb'

/** Null when the copy may go on; else the generic reason it may not. */
export async function refusedDestination(
  item: Pick<StorageMoveItem, 'teamId' | 'payerUserId' | 'to'>,
  spaceId: string,
  session?: ClientSession,
): Promise<'payer_changed' | 'destination_changed' | null> {
  const paid = await storageSpaces().findOne(
    { _id: spaceId, payerUserId: item.payerUserId },
    { projection: { _id: 1 }, session },
  )

  if (!paid) return 'payer_changed'
  if (item.to.provider !== 's3') return null
  const chosen = await storageConnectionHeads().findOne(
    { _id: headId(item.teamId, item.payerUserId), connectionId: item.to.connectionId },
    { projection: { _id: 1 }, session },
  )
  const open =
    chosen &&
    (await storageConnections().findOne(
      {
        _id: item.to.connectionId,
        teamId: item.teamId,
        userId: item.payerUserId,
        state: 'ok',
      },
      { projection: { _id: 1 }, session },
    ))

  return open ? null : 'destination_changed'
}
