// A signed request is taken once across every replica, not only by the one that saw it.
import { withRedis } from '@/lib/redis'

import { CHANNEL_WINDOW_MS } from './channel'

import type { GestaoCapability } from './contract'

const WRITE: readonly GestaoCapability[] = [
  'people.act',
  'moderation.decide',
  'publication_review.decide',
  'stock.write',
  'billing.act',
]

export const requiresWriteNonce = (capability: GestaoCapability, ticketsEnabled: boolean) =>
  WRITE.includes(capability) || (ticketsEnabled && capability === 'tickets.write')

/** Reads that name a customer, so a copied request is not answered again by another replica. */
export const requiresReadNonce = (capability?: GestaoCapability) =>
  capability === 'people.read' || capability === 'billing.read'

export async function claimNonce(nonce: string): Promise<'claimed' | 'repeated' | 'unavailable'> {
  const result = await withRedis<'claimed' | 'repeated'>(async (client) => {
    const set = await client.set(`gestao:nonce:${nonce}`, '1', 'PX', 2 * CHANNEL_WINDOW_MS, 'NX')

    return set === 'OK' ? 'claimed' : 'repeated'
  })

  return result ?? 'unavailable'
}
