// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { skipAutomaticRecall } from '@/mexerica/memory-guidance'

const misses = new Map<string, { attempts: Set<string>; time: number }>()

/** One synonym retry after a miss, scoped to a verified run. No raw search terms in the cache. */
export function lookupBudget(key: string, query: string) {
  const entry = misses.get(key)
  const now = Date.now()

  if (entry && now - entry.time > 300_000) misses.delete(key)
  const current = misses.get(key)
  const digest = createHash('sha256').update(query.trim().toLowerCase()).digest('hex')

  if (
    skipAutomaticRecall(query) ||
    current?.attempts.has(digest) ||
    (current?.attempts.size ?? 0) >= 2
  )
    return

  return (empty: boolean) => {
    if (!empty) return
    if (misses.size >= 2048) misses.delete(misses.keys().next().value ?? '')
    const state = misses.get(key) ?? { attempts: new Set<string>(), time: now }

    if (state.attempts.size < 2) state.attempts.add(digest)
    misses.set(key, state)
  }
}
