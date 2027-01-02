import { items as vaultItems } from '@/lib/vault'

import { passesShared } from '../projects/vault/gate'

import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { VaultOpening } from './store'

/** Whether an open item is one its project shares with everyone behind the turn, `joining` too. */
export async function sharedWithAll(
  opening: VaultOpening,
  sessionId: string,
  joining?: MessageMetadata,
): Promise<boolean> {
  const item = await vaultItems().findOne(
    { _id: opening.itemId },
    { projection: { userId: 1, name: 1 } },
  )

  return item
    ? passesShared(
        { userId: opening.userId, teamId: opening.teamId, sessionId },
        { owner: item.userId, item: item.name },
        joining,
      )
    : false
}
