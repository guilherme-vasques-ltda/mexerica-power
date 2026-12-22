import { agentTriggers } from './trigger-db'

import type { AgentTrigger } from './trigger-db'

/** Deliveries kept for one window; past this the oldest are dropped, and the drop is visible. */
export const HELD_DELIVERIES_MAX = 20

export type HeldDeliveryMeta = {
  source: string
  event?: string
  deliveryId?: string
  fireId?: string
}

export type HeldDeliveryEntry = {
  __held: true
  __heldAt: Date
  payload: unknown
  meta?: HeldDeliveryMeta
}

export type ClaimedWindow =
  | { payload: unknown; coalesced: false; meta?: HeldDeliveryMeta }
  | { payload: unknown; coalesced: true; deliveryIds: string[] }
  | { waitSeconds: number }

export function wrapHeldDelivery(payload: unknown, meta?: HeldDeliveryMeta): HeldDeliveryEntry {
  return {
    __held: true,
    __heldAt: new Date(),
    payload,
    ...(meta ? { meta } : {}),
  }
}

export function unwrapHeldDelivery(raw: unknown): { payload: unknown; meta?: HeldDeliveryMeta } {
  if (
    raw !== null &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    (raw as Record<string, unknown>).__held === true &&
    (raw as Record<string, unknown>).__heldAt instanceof Date &&
    Object.hasOwn(raw, 'payload')
  ) {
    const entry = raw as HeldDeliveryEntry

    return { payload: entry.payload, ...(entry.meta ? { meta: entry.meta } : {}) }
  }

  return { payload: raw }
}

/**
 * Opens the Trigger's `minIntervalSeconds` window for a fire now, or says how long until it
 * opens. When it opens, everything held while it was closed is taken, in arrival order, and
 * returned with `payload` (the delivery that claimed it, if any) as one payload to fire.
 */
export async function claimWindow(
  trigger: AgentTrigger,
  payload?: unknown,
  meta?: HeldDeliveryMeta,
): Promise<ClaimedWindow> {
  const cooldownSeconds = trigger.minIntervalSeconds ?? 0
  const now = new Date()
  const claimed = await agentTriggers().findOneAndUpdate(
    {
      _id: trigger._id,
      $or: [
        { lastRunAt: { $exists: false } },
        { lastRunAt: { $lte: new Date(now.getTime() - cooldownSeconds * 1000) } },
      ],
    },
    { $set: { lastRunAt: now }, $unset: { heldDeliveries: '' } },
    { returnDocument: 'before' },
  )

  if (!claimed) {
    const elapsed = trigger.lastRunAt ? (now.getTime() - trigger.lastRunAt.getTime()) / 1000 : 0

    return { waitSeconds: Math.max(1, Math.ceil(cooldownSeconds - elapsed)) }
  }

  const deliveries = [
    ...(claimed.heldDeliveries ?? []),
    ...(payload === undefined ? [] : [wrapHeldDelivery(payload, meta)]),
  ]

  if (deliveries.length <= 1) {
    const only = unwrapHeldDelivery(deliveries[0])

    return {
      payload: only.payload,
      coalesced: false,
      ...(only.meta ? { meta: only.meta } : {}),
    }
  }

  const unwrapped = deliveries.map(unwrapHeldDelivery)
  const deliveryIds = unwrapped.flatMap((entry) =>
    entry.meta?.deliveryId ? [entry.meta.deliveryId] : [],
  )

  // Several deliveries go together without singular source/event attribution;
  // deliveryIds lets templates reference every delivery in the batch.
  return {
    payload: {
      coalesced: unwrapped.length,
      deliveries: unwrapped.map((entry) => entry.payload),
      ...(deliveryIds.length > 0 ? { deliveryIds } : {}),
    },
    coalesced: true,
    deliveryIds,
  }
}
