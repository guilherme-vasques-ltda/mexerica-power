// A signed request is taken once across every replica, not only by the one that saw it.
import { redisEnabled, withRedis } from '@/lib/redis'

import { CHANNEL_WINDOW_MS } from './channel'

/** The People entry must not accept a request twice across replicas. */
export async function claimNonce(nonce: string): Promise<boolean> {
  if (!redisEnabled()) return false

  return (
    (await withRedis((client) =>
      client.set(`gestao:nonce:${nonce}`, '1', 'PX', 2 * CHANNEL_WINDOW_MS, 'NX'),
    )) === 'OK'
  )
}
