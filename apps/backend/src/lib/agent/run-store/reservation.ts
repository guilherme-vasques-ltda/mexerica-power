import { logError, logEvent } from '@/lib/observability'
import { redisEnabled, withRedis } from '@/lib/redis'

import { trackGuardWrite } from './guards'
import { activeRunReservationKey, OWNER_HEARTBEAT_MS, RESERVATION_TTL_SEC } from './shared'

export type RunReservation =
  | { mode: 'acquired'; release: () => Promise<unknown> }
  | { mode: 'busy' | 'maintenance' | 'coordination_unavailable' }

export async function reserveActiveAgentRunForSession(
  userId: string,
  sessionId: string,
  token: string,
  options: { heartbeatMs?: number } = {},
): Promise<(() => Promise<unknown>) | null> {
  const reservation = await reserveSessionRun(userId, sessionId, token, options)

  return reservation.mode === 'acquired' ? reservation.release : null
}

/**
 * Acquire the short session-claim lease and keep it alive until the handler
 * releases it. The active-run hash remains the primary guard, but its first
 * heartbeat is asynchronous and can be delayed or lost during Redis failover.
 * This independent lease prevents that gap from reopening during a long turn.
 */
export async function reserveSessionRun(
  userId: string,
  sessionId: string,
  token: string,
  options: { heartbeatMs?: number } = {},
): Promise<RunReservation> {
  if (!redisEnabled()) return { mode: 'acquired', release: async () => {} }
  const key = activeRunReservationKey(userId, sessionId)
  const heartbeatMs = options.heartbeatMs ?? OWNER_HEARTBEAT_MS
  // Read the holder in the same operation that fails to acquire its lease.
  const result = await withRedis((c) =>
    c.eval(
      `
        local holder = redis.call('GET', KEYS[1])
        if holder then return holder end
        redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
        return ''
      `,
      1,
      key,
      token,
      RESERVATION_TTL_SEC,
    ),
  )

  if (typeof result !== 'string') return { mode: 'coordination_unavailable' }
  if (result.startsWith('operation:')) return { mode: 'maintenance' }
  if (result) return { mode: 'busy' }
  const state = { released: false, refreshStopped: false }
  const stopRefresh = () => {
    if (state.refreshStopped) return
    state.refreshStopped = true
    clearInterval(timer)
  }
  const refresh = async () => {
    const refreshed = await withRedis((c) =>
      c.eval(
        `
          if redis.call('GET', KEYS[1]) == ARGV[1] then
            return redis.call('EXPIRE', KEYS[1], ARGV[2])
          end
          return 0
        `,
        1,
        key,
        token,
        RESERVATION_TTL_SEC,
      ),
    )

    if (refreshed === 0 && !state.released) {
      stopRefresh()
      logEvent('warn', 'agent.run.redis_reservation_lease_lost', {
        user_id: userId,
        session_id: sessionId,
        redis_reservation_key: key,
      })
    }
  }

  const timer = setInterval(() => {
    void refresh().catch((err: unknown) => {
      logError('agent.run.redis_reservation_refresh_failed', err, {
        user_id: userId,
        session_id: sessionId,
        redis_reservation_key: key,
      })
    })
  }, heartbeatMs)

  const releaseReservation = async () => {
    if (state.released) return
    state.released = true
    stopRefresh()
    const release = withRedis((c) =>
      c.eval(
        `
          if redis.call('GET', KEYS[1]) == ARGV[1] then
            return redis.call('DEL', KEYS[1])
          end
          return 0
        `,
        1,
        key,
        token,
      ),
    )

    trackGuardWrite(release)
    await release.catch((err: unknown) => {
      logError('agent.run.redis_reservation_release_failed', err, {
        user_id: userId,
        session_id: sessionId,
        redis_reservation_key: key,
      })
    })
  }

  return { mode: 'acquired', release: releaseReservation }
}
