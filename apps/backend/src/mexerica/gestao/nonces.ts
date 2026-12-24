// A signed request is taken once across every replica, not only by the one that saw it.
import { redisEnabled, withRedis } from '@/lib/redis'

import { CHANNEL_WINDOW_MS } from './channel'

/** Refused when Redis is set up but does not answer. With none, there is one replica and its memory. */
export async function claimNonce(nonce: string): Promise<boolean> {
  if (!redisEnabled()) return true

  return (
    (await withRedis((client) =>
      client.set(`gestao:nonce:${nonce}`, '1', 'PX', 2 * CHANNEL_WINDOW_MS, 'NX'),
    )) === 'OK'
  )
}
