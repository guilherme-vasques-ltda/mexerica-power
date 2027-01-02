import { logError } from '@/lib/observability'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import type { Collection } from 'mongodb'

/** A stored copy of a public catalog is read again once a day. */
export const DAILY_REFRESH_MS = 24 * 60 * 60 * 1000
const CHECK_EVERY_MS = 60 * 60 * 1000
const FIRST_CHECK_MS = 5_000

export type DailyCopy = { read(): Promise<{ readAt: Date } | null> }

/** Whether the stored copy is missing or a day old. */
export async function dailyRefreshDue(store: DailyCopy, now: number) {
  const kept = await store.read()

  return !kept || now - kept.readAt.getTime() >= DAILY_REFRESH_MS
}

/**
 * Refreshes on start, when the stored copy is missing or a day old, and checks every hour after.
 * Returns a stop function.
 */
export function startDailyRefresh({
  enabled,
  refresh,
  store,
  failure,
  now = () => Date.now(),
}: {
  enabled: () => boolean
  refresh: () => Promise<unknown>
  store: DailyCopy
  /** The event a failed refresh is logged as. */
  failure: string
  now?: () => number
}) {
  const check = async () => {
    if (!enabled()) return
    try {
      if (await dailyRefreshDue(store, now())) await refresh()
    } catch (error) {
      logError(failure, error)
    }
  }
  const first = setTimeout(() => void check(), FIRST_CHECK_MS)
  const timer = setInterval(() => void check(), CHECK_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}

type LeaseDoc = { _id: string; leaseUntil?: Date }

/** One refresh at a time across instances: the `lease` document of the copy's own collection. */
export function mongoLease<T extends LeaseDoc>(collection: () => Collection<T>) {
  const leases = () => collection() as unknown as Collection<LeaseDoc>

  return {
    /** Takes the refresh for this instance until `until`, unless another one holds it. */
    async claim(now: Date, until: Date) {
      try {
        await leases().updateOne(
          {
            _id: 'lease',
            $or: [{ leaseUntil: { $lte: now } }, { leaseUntil: { $exists: false } }],
          },
          { $set: { leaseUntil: until } },
          { upsert: true },
        )

        return true
      } catch (error) {
        // Another instance holds the lease: the upsert hits the existing document's id.
        if (isDuplicateKey(error)) return false
        throw error
      }
    },
    async release() {
      await leases().updateOne({ _id: 'lease' }, { $set: { leaseUntil: new Date(0) } })
    },
  }
}
