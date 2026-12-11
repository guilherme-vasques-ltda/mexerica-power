// Delivery confirmation for a transfer group (MEP-392, hardened in round 2 after the Safe review).
//
// Three rules, one per finding:
// 1. The confirmation is bound to the group's recipient. A session-scoped caller must be the
//    bot's own computer for an upload (the runtime that owns the conversation), and the sender
//    themself for a download. A team-scoped caller with no session may confirm only a group they
//    created and that belongs to no conversation. Knowing the group id is never enough.
// 2. Confirmation is per item. Only the items the caller names — and that are ready — are
//    confirmed and deleted; the rest stays. No whole-group stamp from a partial download.
// 3. Deletion waits for the organized copy. When a group has an eligible destination (the
//    person's own bucket or the operator's managed one), an item's temporary object is deleted
//    only after its copy is durably stored. Delivery alone never deletes the last source.
import { AppError } from '@/lib/errors'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { groupRecipient } from './recipient'
import { loadGroup, view } from './service-shared'

import type { RecipientDeps } from './recipient'
import type { TransferGroupView, TransferScope } from './service-shared'
import type { FileTransferGroup, FileTransferItem } from '@/models'

type Deleter = {
  deleteObject: (ref: { bucket: string; region: string; key: string }) => Promise<void>
}

export type DeliveryDeps = {
  provider?: Deleter
  recipient?: RecipientDeps
  /**
   * Eligibility and progress of the organized copy. Returns the copied item ids, or null when
   * no copy is owed at all. An empty list means a copy is owed but none has landed yet.
   */
  copiedItemIds?: (groupId: string) => Promise<string[] | null>
}

export type DeliveryResult = TransferGroupView & {
  confirmedItemIds: string[]
  deleted: number
  deleteFailed: number
  /** Confirmed items whose deletion waits for the organized copy (MEP-392 r2). */
  heldForCopy: string[]
}

function assertRecipient(
  scope: TransferScope,
  group: FileTransferGroup,
  recipient: { sessionId: string | null; ownerUserId: string | null; runtimeId: string | null },
): void {
  const forbidden = () =>
    new AppError(403, 'forbidden', 'This transfer belongs to another conversation')

  if (recipient.sessionId) {
    // Session-scoped group: the caller must come through that very session (mounted agent
    // credential), and for an upload the credential's computer must be the conversation's
    // computer — only the bot's computer confirms what it pulled.
    if (scope.sessionId !== recipient.sessionId) throw forbidden()
    if (
      group.direction === 'upload' &&
      recipient.runtimeId &&
      scope.runtimeId !== recipient.runtimeId
    )
      throw forbidden()

    return
  }

  // Team-scoped group: only its creator, through the team mount, may confirm.
  if (scope.sessionId || group.userId !== scope.userId) throw forbidden()
}

async function deleteOne(provider: Deleter, item: FileTransferItem): Promise<boolean> {
  try {
    await provider.deleteObject({ bucket: item.bucket, region: item.region, key: item.objectKey })

    return true
  } catch {
    return false
  }
}

/**
 * Confirms delivery of the named ready items and deletes their temporary objects, subject to the
 * organized-copy rule. Idempotent per item: a repeated confirmation deletes nothing twice.
 * An empty `itemIds` confirms every ready item (the whole-group convenience the pull script
 * uses only when it pulled them all).
 */
export async function confirmDelivery(
  scope: TransferScope,
  groupId: string,
  itemIds: string[] | undefined,
  deps: DeliveryDeps = {},
): Promise<DeliveryResult> {
  const group = await loadGroup(scope, groupId)
  const recipient = await groupRecipient(group, deps.recipient)

  assertRecipient(scope, group, recipient)

  const items = await fileTransferItems().find({ groupId: group._id }).toArray()
  const byId = new Map(items.map((item) => [item._id.toHexString(), item]))
  // undefined = every ready item (legacy whole-group convenience); an explicit list — even
  // empty — confirms only what it names (MEP-392 r2 finding 2, Kodus high).
  const wanted =
    itemIds ?? items.filter((i) => i.status === 'ready').map((i) => i._id.toHexString())
  const targets = wanted
    .map((id) => byId.get(id))
    .filter((item): item is FileTransferItem => Boolean(item) && item!.status === 'ready')
  const provider = deps.provider ?? getStorageProvider(scope.teamId.toHexString())
  const copied = deps.copiedItemIds ? await deps.copiedItemIds(groupId) : null
  const confirmed = new Set(group.deliveredItemIds ?? [])
  const heldForCopy: string[] = []
  let deleted = 0
  let deleteFailed = 0
  const now = new Date()

  for (const item of targets) {
    const id = item._id.toHexString()

    if (item.deliveredAt) {
      confirmed.add(id)
      continue
    }
    // An organized copy is owed but has not landed for this item: keep the object. The item is
    // confirmed only once the copy is in, so a repeat confirmation after the sweep deletes it.
    if (copied && !copied.includes(id)) {
      heldForCopy.push(id)
      continue
    }
    // Claim atomically first: a concurrent confirmation that loses the claim skips the item
    // instead of deleting the same object twice (Kodus high, round 2).
    const claimed = await fileTransferItems().updateOne(
      { _id: item._id, deliveredAt: { $exists: false } },
      { $set: { deliveredAt: now } },
    )

    if (claimed.matchedCount !== 1) {
      confirmed.add(id)
      continue
    }
    if (await deleteOne(provider, item)) {
      deleted++
      confirmed.add(id)
    } else {
      deleteFailed++
      // Give the claim back so a retry can confirm this item again.
      await fileTransferItems().updateOne({ _id: item._id }, { $unset: { deliveredAt: '' } })
    }
  }

  const allDelivered = items.every(
    (item) => item.status !== 'ready' || confirmed.has(item._id.toHexString()),
  )

  await fileTransferGroups().updateOne(
    { _id: group._id },
    {
      $addToSet: { deliveredItemIds: { $each: [...confirmed] } },
      ...(allDelivered && !group.deliveredAt ? { $set: { deliveredAt: now } } : {}),
    },
  )

  return {
    ...(await view(
      { ...group, deliveredItemIds: [...confirmed], ...(allDelivered ? { deliveredAt: now } : {}) },
      items,
    )),
    confirmedItemIds: [...confirmed],
    deleted,
    deleteFailed,
    heldForCopy,
  }
}
