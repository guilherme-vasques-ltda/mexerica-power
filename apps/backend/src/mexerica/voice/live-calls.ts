/**
 * The live voice calls of this process by person, so withdrawing the AI sharing consent or asking
 * to delete the account ends them at once, not at the call's next periodic check. In memory: the
 * calls of another process still end at their own check.
 */
const calls = new Map<string, Set<() => void>>()

/** Keeps `end` for this person's call until the returned release. */
export function holdLiveCall(userId: string, end: () => void): () => void {
  const mine = calls.get(userId) ?? new Set<() => void>()

  mine.add(end)
  calls.set(userId, mine)

  return () => {
    mine.delete(end)
    if (mine.size === 0 && calls.get(userId) === mine) calls.delete(userId)
  }
}

/** How many live calls this process holds. */
export const liveCallCount = () => [...calls.values()].reduce((sum, mine) => sum + mine.size, 0)

/** Ends every live call of this person in this process, right now. */
export function endLiveCallsOf(userId: string) {
  const mine = calls.get(userId)

  if (!mine) return
  calls.delete(userId)
  for (const end of mine) end()
}
