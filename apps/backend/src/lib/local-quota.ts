import { consumePairQuota } from '@/lib/download-handoff-rate-limit'
import { redisEnabled } from '@/lib/redis'

import type { QuotaWindow } from '@/lib/download-handoff-rate-limit'

type Counter = { count: number; resetAt: number }

const MAX_COUNTERS = 50_000

// One process only. A deployment with Redis shares its quota across replicas
// there; this stands in only where Redis is not configured at all.
const counters = new Map<string, Counter>()

function live(key: string, now: number): Counter | undefined {
  const counter = counters.get(key)

  if (counter && counter.resetAt > now) return counter
  counters.delete(key)

  return undefined
}

function prune(now: number) {
  if (counters.size < MAX_COUNTERS) return
  for (const [key, counter] of counters) if (counter.resetAt <= now) counters.delete(key)
}

/**
 * Consumes one unit from both windows, or from neither, like the shared
 * script. A request over either limit increments nothing.
 */
export function consumeLocalPairQuota(
  first: QuotaWindow,
  second: QuotaWindow,
  now = Date.now(),
): 'allowed' | 'limited' {
  const windows = [first, second]

  if (windows.some((w) => (live(w.key, now)?.count ?? 0) >= w.limit)) return 'limited'
  prune(now)
  for (const w of windows) {
    const counter = live(w.key, now) ?? { count: 0, resetAt: now + w.windowSeconds * 1000 }

    counter.count += 1
    counters.set(w.key, counter)
  }

  return 'allowed'
}

/**
 * The shared quota, or this process's own where Redis is not configured at all.
 * A configured Redis that is down stays 'unavailable': a count per process
 * would not stand in for the shared one.
 */
export async function consumePairQuotaOrLocal(
  first: QuotaWindow,
  second: QuotaWindow,
): Promise<'allowed' | 'limited' | 'unavailable'> {
  const shared = await consumePairQuota(first, second)

  return shared === 'unavailable' && !redisEnabled() ? consumeLocalPairQuota(first, second) : shared
}

export function resetLocalQuota() {
  counters.clear()
}
