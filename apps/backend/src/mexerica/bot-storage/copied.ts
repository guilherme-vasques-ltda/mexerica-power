// Which transfer items already have their organized copy durably stored (MEP-392 r2).
// The delivery confirmation asks this before deleting a temporary object: when a group is
// eligible for a copy, the temporary is the last source until the copy lands, so delivery
// alone must not delete it. Imported by the file-transfer route, never the other way round.
import { config } from '@/config'

import { storageTransferSweeps } from './store'

/**
 * The item ids of this group whose organized copy is stored. Null means no copy is owed at all
 * (bot-storage off, so nothing will ever be copied): delivery may delete. When bot-storage is
 * on, the answer is the copied list — empty until the sweep lands each copy — so a delivery
 * confirmed before the sweep holds its temporary objects instead of deleting the only source.
 * A later confirmation (or the sweep's own pass) deletes them once the copy is in.
 */
export async function copiedItemIdsOf(groupId: string): Promise<string[] | null> {
  if (!config.mexericaBotStorage.enabled) return null
  const row = await storageTransferSweeps().findOne({ _id: groupId })

  return row?.copiedItemIds ?? []
}
