// What the skill link and skill pack watches share: one server checks a source every six hours.
import type { Collection, Filter, OptionalUnlessRequiredId, UpdateFilter } from 'mongodb'

export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

/** Takes `first._id` for this round, adding it when new; null when a server checked it recently. */
export async function leaseCheck<T extends { _id: string; checkedAt: Date }>(
  checks: Collection<T>,
  first: T,
): Promise<T | null> {
  const due = new Date(first.checkedAt.getTime() - CHECK_INTERVAL_MS + 60_000)
  const previous = await checks.findOneAndUpdate(
    { _id: first._id, checkedAt: { $lt: due } } as Filter<T>,
    { $set: { checkedAt: first.checkedAt } } as UpdateFilter<T>,
  )

  if (previous) return previous as T
  try {
    await checks.insertOne(first as OptionalUnlessRequiredId<T>)

    return first
  } catch {
    return null
  }
}

/** Runs `check` after `firstMs` and then hourly while enabled, never two at once. */
export function startHourlyWatch(
  enabled: () => boolean,
  firstMs: number,
  check: () => Promise<void>,
) {
  let running = false
  const round = async () => {
    if (running || !enabled()) return
    running = true
    try {
      await check()
    } finally {
      running = false
    }
  }

  setTimeout(() => void round(), firstMs).unref()
  setInterval(() => void round(), 60 * 60 * 1000).unref()
}
