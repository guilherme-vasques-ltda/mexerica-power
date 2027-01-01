import type { HeldDeliveryEntry } from '@/lib/agent/trigger-held-claim'

/** Longer than a living server goes without saying it is still delivering. */
export const KEPT_MS = 20_000

/** Deliveries accepted from their sender and on their way to the conversation, on the Trigger itself. */
export type KeptDelivery = {
  fireId: string
  /** What fires together, in arrival order. */
  deliveries: HeldDeliveryEntry[]
  /** Another server takes it from here: the one delivering it keeps moving this forward. */
  nextAt: Date
  tries: number
}

export const keptEntry = (fireId: string, now = new Date()): Omit<KeptDelivery, 'deliveries'> => ({
  fireId,
  nextAt: new Date(now.getTime() + KEPT_MS),
  tries: 0,
})
