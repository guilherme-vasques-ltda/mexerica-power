// Sign-in tries of an address, counted across every server. Each server also keeps its own count,
// which is all there is while Redis is off or cannot answer.
import { createHash } from 'node:crypto'

import { consumeQuota } from '@/lib/download-handoff-rate-limit'
import { redisEnabled } from '@/lib/redis'

import { WindowLimit } from './window-limit'

const WINDOW_MS = 10 * 60_000

export type PastShared = (address: string, limit: number) => Promise<boolean>

const pastShared: PastShared = async (address, limit) => {
  if (!redisEnabled()) return false
  const key = `gestao:sign-in:${createHash('sha256').update(address).digest('hex')}`

  return (await consumeQuota({ key, limit, windowSeconds: WINDOW_MS / 1_000 })) === 'limited'
}

/** Counts one try; true when its address is past the limit here or across the servers. */
export function signInLimiter(limit: number, shared = pastShared) {
  const here = new WindowLimit(limit, WINDOW_MS)

  return async (address: string, now: number) =>
    here.hit(address, now) || (await shared(address, limit))
}
