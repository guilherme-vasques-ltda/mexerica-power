// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// When a session was last stopped. The turn a Stop is meant for may be watched by another replica
// than the one that took the Stop, so it is kept in Redis; this replica also keeps its own.
import { setTimeout as sleep } from 'node:timers/promises'

import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { redisEnabled, withRedis } from '@/lib/redis'

import { RUNTIME_ACCESS_REVOKED } from './devices/local-runtime/protocol'

// A runtime can take a while to end the turn it was asked to stop.
const STOPPED_SEC = 5 * 60

// A Stop pressed as a turn ended is still on its way for a moment. It must not meet the turn that a
// queued message starts, which the person who pressed it had not seen.
const STOP_ON_ITS_WAY_MS = 1_000

/** A turn the runtime started by itself, as the clients saw it start and end. */
export type EndedTurn = { startedAt: number; endedAt: number }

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
  const at = Date.now()

  if (stoppedHere.size > 10_000) stoppedHere.clear()
  stoppedHere.set(session, at)
  void withRedis((c) => c.set(stoppedKey(session), String(at), 'EX', STOPPED_SEC)).catch(() => null)
}

async function stopRecordedSince(
  userId: string,
  sessionId: string,
  since: number,
): Promise<boolean | null> {
  const session = sessionOf(userId, sessionId)

  if ((stoppedHere.get(session) ?? 0) >= since) return true
  if (!redisEnabled()) return false
  const at = await withRedis(async (c) => (await c.get(stoppedKey(session))) ?? '0')

  return at === null ? null : Number(at) >= since
}

/**
 * Whether a Stop came at or after `since`, the start of a turn: that turn is the one it was meant
 * for. True too when Redis cannot say: the caller then waits as it would after a Stop.
 */
export async function stoppedSince(
  userId: string,
  sessionId: string,
  since: number,
): Promise<boolean> {
  return (await stopRecordedSince(userId, sessionId, since)) ?? true
}

export async function stoppedRuntimeConnection(
  error: unknown,
  run: { userId: string; sessionId: string; createdAt: number },
): Promise<boolean> {
  return (
    error instanceof OpenAbConnectionLostError &&
    error.reason === RUNTIME_ACCESS_REVOKED &&
    (await stopRecordedSince(run.userId, run.sessionId, run.createdAt)) === true
  )
}

/** Whether a person stopped this turn, or was about to as it ended; answers once that is known. */
export async function stopMeantFor(
  userId: string,
  sessionId: string,
  { startedAt, endedAt }: EndedTurn,
): Promise<boolean> {
  const wait = Math.max(endedAt + STOP_ON_ITS_WAY_MS - Date.now(), 0)

  await sleep(wait, undefined, { ref: false })

  return stoppedSince(userId, sessionId, startedAt)
}
