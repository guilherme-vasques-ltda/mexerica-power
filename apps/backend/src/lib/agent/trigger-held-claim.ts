import { randomUUID } from 'node:crypto'

import { agentTriggers } from './trigger-db'

import type { AgentTrigger } from './trigger-db'

/** Deliveries kept for one window; past this the oldest are dropped, and the drop is visible. */
export const HELD_DELIVERIES_MAX = 20

export type ClaimedTriggerDelivery = {
  fireId: string
  deliveries: unknown[]
  deliveryIds?: string[]
}

export const claimedDeliveryPayload = ({ deliveries }: ClaimedTriggerDelivery) =>
  deliveries.length > 1 ? { coalesced: deliveries.length, deliveries } : deliveries[0]

/**
 * Opens and consumes a delivery window independently of whether its turn runs.
 * Move the held payloads and claim identity together so a stalled worker can
 * recover this exact fire from Mongo instead of reconstructing another batch.
 */
export async function claimWindow(
  trigger: AgentTrigger,
  payload?: unknown,
  deliveryId?: string,
): Promise<ClaimedTriggerDelivery | { waitSeconds: number }> {
  const cooldownSeconds = trigger.minIntervalSeconds ?? 0
  const now = new Date()
  const cutoff = new Date(now.getTime() - cooldownSeconds * 1000)
  const incoming = payload === undefined ? [] : [payload]
  const fireId = deliveryId ?? randomUUID()
  const claimed = await agentTriggers().findOneAndUpdate(
    {
      _id: trigger._id,
      claimedDelivery: { $exists: false },
      ...(payload === undefined ? { 'heldDeliveries.0': { $exists: true } } : {}),
      $expr: {
        $lte: [{ $ifNull: ['$lastWindowClaimAt', '$lastRunAt', null] }, cutoff],
      },
    },
    [
      {
        $set: {
          lastWindowClaimAt: now,
          claimedDelivery: {
            fireId: { $literal: fireId },
            ...(trigger.triggerType === 'composio'
              ? {
                  deliveryIds: {
                    $setUnion: [
                      { $ifNull: ['$heldDeliveryIds', []] },
                      { $literal: deliveryId ? [deliveryId] : [] },
                    ],
                  },
                }
              : {}),
            deliveries: {
              $concatArrays: [
                { $ifNull: ['$heldDeliveries', []] },
                deliveryId
                  ? {
                      $cond: [
                        { $in: [{ $literal: deliveryId }, { $ifNull: ['$heldDeliveryIds', []] }] },
                        [],
                        { $literal: incoming },
                      ],
                    }
                  : { $literal: incoming },
              ],
            },
          },
        },
      },
      { $unset: ['heldDeliveries', 'heldDeliveryIds'] },
    ],
    { returnDocument: 'after', projection: { claimedDelivery: 1 } },
  )

  if (claimed?.claimedDelivery) return claimed.claimedDelivery
  const current = await agentTriggers().findOne(
    { _id: trigger._id },
    { projection: { lastWindowClaimAt: 1, lastRunAt: 1 } },
  )
  const last = current?.lastWindowClaimAt ?? current?.lastRunAt
  const elapsed = last ? (now.getTime() - last.getTime()) / 1000 : 0

  return { waitSeconds: Math.max(1, Math.ceil(cooldownSeconds - elapsed)) }
}

export async function finishWindowClaim(trigger: AgentTrigger, fireId: string) {
  await agentTriggers().updateOne(
    { _id: trigger._id, 'claimedDelivery.fireId': fireId },
    { $unset: { claimedDelivery: '' } },
  )
}
