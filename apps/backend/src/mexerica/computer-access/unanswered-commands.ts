/** Commands an automatic turn already asked for without an answer, so it does not ask again. */
const unanswered = new Map<string, number>()
const UNANSWERED_KEPT_MS = 30 * 60_000

/** At most this many are kept; the oldest goes first. */
export const UNANSWERED_KEPT = 500

/** How many unanswered commands this replica remembers, for tests. */
export function unansweredCount(): number {
  return unanswered.size
}

export function askedUnanswered(key: string): boolean {
  const now = Date.now()

  for (const [entry, at] of unanswered) if (now - at > UNANSWERED_KEPT_MS) unanswered.delete(entry)

  return unanswered.has(key)
}

export function keepUnanswered(key: string): void {
  unanswered.set(key, Date.now())
  for (const oldest of unanswered.keys()) {
    if (unanswered.size <= UNANSWERED_KEPT) break
    unanswered.delete(oldest)
  }
}
