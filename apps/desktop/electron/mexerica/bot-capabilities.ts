// What the server supports. A dozen features ask it within the same second while the app opens, so
// they share one answer: the one on its way, or the last one for a few seconds.
export const BOT_CAPABILITIES_ROUTE = '/agent/bots/capabilities'
const KEEP_MS = 5_000

// By the account's own signal, so an answer never reaches another account.
const reads = new WeakMap<AbortSignal, { until: number; answer: Promise<unknown> }>()

export function sharedBotCapabilities<T>(
  account: AbortSignal,
  ask: () => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  const kept = reads.get(account)

  if (kept && now() < kept.until) return kept.answer as Promise<T>
  const read = { until: Infinity, answer: ask() }

  reads.set(account, read)
  read.answer.then(
    () => {
      read.until = now() + KEEP_MS
    },
    () => {
      if (reads.get(account) === read) reads.delete(account)
    },
  )

  return read.answer
}
