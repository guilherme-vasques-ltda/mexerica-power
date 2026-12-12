import { consumePairQuota } from '@/lib/download-handoff-rate-limit'
import { logEvent } from '@/lib/observability'
import { redisEnabled } from '@/lib/redis'

import type { QuotaWindow } from '@/lib/download-handoff-rate-limit'

type Counter = { count: number; resetAt: number }

const MAX_COUNTERS = 50_000

// One process only. With Redis the quota is shared across replicas there; this
// stands in where Redis is not configured, and while a configured one is down.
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
 * The shared quota, or this process's own while the shared one cannot answer
 * (Redis not configured, or down). A count per process is weaker than the shared
 * one, but it still bounds a single replica instead of letting every request through.
 */
export async function consumePairQuotaOrLocal(
  first: QuotaWindow,
  second: QuotaWindow,
): Promise<'allowed' | 'limited'> {
  const shared = await consumePairQuota(first, second)

  if (shared !== 'unavailable') return shared
  if (redisEnabled()) logEvent('warn', 'auth.email_otp.quota_unavailable', {})

  return consumeLocalPairQuota(first, second)
}

export function resetLocalQuota() {
  counters.clear()
}
