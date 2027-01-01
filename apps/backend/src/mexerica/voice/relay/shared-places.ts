// The calls of one person across every server (MEP-2656). Each connected call renews its place here,
// so one whose server died frees it soon. Without Redis, each server's own count is the limit.
import { setTimeout as sleep } from 'node:timers/promises'

import { redisEnabled, withRedis } from '@/lib/redis'

import { TICKET_MS } from './limits'

const LEASE_MS = 20_000
const RENEW_MS = 5_000
/** A call just ended on another server may still be leaving its place. */
const TRIES = 4
const TRY_EVERY_MS = 250

const key = (userId: string) => `atlas:voice:calls:${userId}`

const CLAIM = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[2])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[4]) then return 0 end
redis.call('ZADD', KEYS[1], ARGV[2] + ARGV[3], ARGV[1])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 1
`

/** False when this person already has `limit` calls, here or on another server. */
export async function claimPlace(userId: string, id: string, limit: number): Promise<boolean> {
  if (!redisEnabled()) return true
  for (let left = TRIES; left > 0; left--) {
    const claimed = await withRedis((redis) =>
      redis.eval(CLAIM, 1, key(userId), id, Date.now(), TICKET_MS, limit),
    )

    if (claimed !== 0) return true
    if (left > 1) await sleep(TRY_EVERY_MS)
  }

  return false
}

/** Keeps a connected call's place until the returned function runs. */
export function holdPlace(userId: string, id: string): () => void {
  if (!redisEnabled()) return () => undefined
  const renew = () =>
    void withRedis((redis) =>
      redis
        .multi()
        .zadd(key(userId), Date.now() + LEASE_MS, id)
        .pexpire(key(userId), TICKET_MS)
        .exec(),
    )
  const timer = setInterval(renew, RENEW_MS)

  timer.unref()
  renew()

  return () => {
    clearInterval(timer)
    void withRedis((redis) => redis.zrem(key(userId), id))
  }
}
