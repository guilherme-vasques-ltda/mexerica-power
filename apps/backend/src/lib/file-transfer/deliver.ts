// Delivery confirmation for a transfer group (MEP-392). The consumer (the bot's computer after
// it pulled the files, or the app after it downloaded what the bot generated) confirms, and the
// temporary objects are deleted right away; the bucket lifecycle rule is only the backstop.
// A group is delivered at most once: the claim is the atomic stamp of deliveredAt, so a second
// confirmation — or one racing the sweep's copy — deletes nothing twice and reports the same state.
import { loadGroup } from './service-shared'

import type { TransferGroupView, TransferScope } from './service-shared'
import type { FileTransferItem } from '@/models'

import { getStorageProvider } from '@/lib/storage'
import { fileTransferGroups, fileTransferItems } from '@/models'
import { view } from './service-shared'

type Deleter = {
  deleteObject: (ref: { bucket: string; region: string; key: string }) => Promise<void>
}

async function deleteTemporary(
  provider: Deleter,
  items: FileTransferItem[],
): Promise<{ deleted: number; failed: number }> {
  let deleted = 0
  let failed = 0

  for (const item of items) {
    try {
      await provider.deleteObject({ bucket: item.bucket, region: item.region, key: item.objectKey })
      deleted++
    } catch {
      failed++
    }
  }

  return { deleted, failed }
}

/**
 * Confirms delivery of a ready (or partial, with at least one ready item) group and deletes its
 * temporary objects. Returns the group view; a group already delivered comes back unchanged and
 * nothing is deleted again. A delete that fails is counted and reported in the result, never
 * hidden: the lifecycle rule removes the object within a day either way.
 */
export async function confirmDelivery(
  scope: TransferScope,
  groupId: string,
  deps: { provider?: Deleter } = {},
): Promise<TransferGroupView & { deleted: number; deleteFailed: number }> {
  const group = await loadGroup(scope, groupId)
  const items = await fileTransferItems().find({ groupId: group._id }).toArray()

  if (group.deliveredAt) return { ...(await view(group, items)), deleted: 0, deleteFailed: 0 }

  const ready = items.filter((item) => item.status === 'ready')

  if (ready.length === 0) return { ...(await view(group, items)), deleted: 0, deleteFailed: 0 }

  const claimed = await fileTransferGroups().updateOne(
    { _id: group._id, deliveredAt: { $exists: false } },
    { $set: { deliveredAt: new Date() } },
  )

  if (claimed.matchedCount !== 1)
    return { ...(await view(group, items)), deleted: 0, deleteFailed: 0 }

  const provider = deps.provider ?? getStorageProvider(scope.teamId.toHexString())
  const { deleted, failed } = await deleteTemporary(provider, items)

  return {
    ...(await view({ ...group, deliveredAt: new Date() }, items)),
    deleted,
    deleteFailed: failed,
  }
}
