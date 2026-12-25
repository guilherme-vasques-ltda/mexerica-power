// Which sessions were stopped a moment ago. The turn a Stop ends may be watched by another
// replica than the one that took the Stop, so it is kept in Redis; this replica also keeps its own.
import { redisEnabled, withRedis } from '@/lib/redis'

// A runtime can take a while to end the turn it was asked to stop.
const STOPPED_SEC = 5 * 60

const stoppedHere = new Map<string, number>()
const stoppedKey = (session: string) => `atlas:agentrun-stopped:${session}`

/** Never fails: a Stop goes on without it. */
export async function rememberStop(session: string): Promise<void> {
  if (stoppedHere.size > 10_000) stoppedHere.clear()
  stoppedHere.set(session, Date.now() + STOPPED_SEC * 1000)
  await withRedis((c) => c.set(stoppedKey(session), '1', 'EX', STOPPED_SEC))
}

/** True too when Redis cannot say: the caller then waits as it would after a Stop. */
export async function stoppedLately(session: string): Promise<boolean> {
  if ((stoppedHere.get(session) ?? 0) > Date.now()) return true
  if (!redisEnabled()) return false

  return (await withRedis((c) => c.exists(stoppedKey(session)))) !== 0
}
