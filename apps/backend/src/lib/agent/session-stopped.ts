// Which sessions were stopped a moment ago. The turn a Stop ends may be watched by another
// replica than the one that took the Stop, so it is kept in Redis; this replica also keeps its own.
import { redisEnabled, withRedis } from '@/lib/redis'

// A runtime can take a while to end the turn it was asked to stop.
const STOPPED_SEC = 5 * 60

const stoppedHere = new Map<string, number>()
const sessionOf = (userId: string, sessionId: string) => `${userId}:${sessionId}`
const stoppedKey = (session: string) => `atlas:agentrun-stopped:${session}`

/**
 * The session was stopped: its queue waits out the retry already scheduled, and the end of the
 * stopped turn does not cut that short. Called before the turn is asked to stop, which never waits
 * for Redis.
 */
export function sessionStopped(userId: string, sessionId: string): void {
  const session = sessionOf(userId, sessionId)

  if (stoppedHere.size > 10_000) stoppedHere.clear()
  stoppedHere.set(session, Date.now() + STOPPED_SEC * 1000)
  void withRedis((c) => c.set(stoppedKey(session), '1', 'EX', STOPPED_SEC)).catch(() => null)
}

/** True too when Redis cannot say: the caller then waits as it would after a Stop. */
export async function stoppedLately(userId: string, sessionId: string): Promise<boolean> {
  const session = sessionOf(userId, sessionId)

  if ((stoppedHere.get(session) ?? 0) > Date.now()) return true
  if (!redisEnabled()) return false

  return (await withRedis((c) => c.exists(stoppedKey(session)))) !== 0
}
