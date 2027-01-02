// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError, logEvent } from '@/lib/observability'
import { redisEnabled, withRedis } from '@/lib/redis'

import { trackGuardWrite } from './guards'
import { activeRunReservationKey, OWNER_HEARTBEAT_MS, RESERVATION_TTL_SEC } from './shared'

export type ReservationRelease = (() => Promise<unknown>) & {
  readonly token: string
  readonly signal: AbortSignal
  readonly isLost: () => boolean
  /** Re-verifies in Redis that this exact token still holds the reservation and refreshes TTL. */
  readonly verify: () => Promise<boolean>
}

function attachReservationHandle(
  release: () => Promise<unknown>,
  handle: Pick<ReservationRelease, 'token' | 'signal' | 'isLost' | 'verify'>,
): ReservationRelease {
  return Object.assign(release, handle)
}

export async function isAgentRunReservationFree(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  if (!redisEnabled()) return true

  return (
    (await withRedis((client) => client.exists(activeRunReservationKey(userId, sessionId)))) === 0
  )
}

/**
 * Acquire the short session-claim lease and keep it alive until the handler
 * releases it. The active-run hash remains the primary guard, but its first
 * heartbeat is asynchronous and can be delayed or lost during Redis failover.
 * This independent lease prevents that gap from reopening during a long turn.
 */
export async function reserveActiveAgentRunForSession(
  userId: string,
  sessionId: string,
  token: string,
  options: { heartbeatMs?: number } = {},
): Promise<ReservationRelease | null> {
  const abort = new AbortController()
  const state = { released: false, lost: false, refreshStopped: false }

  if (!redisEnabled()) {
    return attachReservationHandle(
      () => {
        state.released = true

        return Promise.resolve()
      },
      {
        token,
        signal: abort.signal,
        isLost: () => state.lost,
        verify: () => Promise.resolve(!state.released && !state.lost),
      },
    )
  }
  const key = activeRunReservationKey(userId, sessionId)
  const heartbeatMs = options.heartbeatMs ?? OWNER_HEARTBEAT_MS
  const result = await withRedis((c) => c.set(key, token, 'EX', RESERVATION_TTL_SEC, 'NX'))

  if (result !== 'OK') return null
  const stopRefresh = () => {
    if (state.refreshStopped) return
    state.refreshStopped = true
    clearInterval(timer)
  }
  const markLost = () => {
    if (state.lost) return
    state.lost = true
    stopRefresh()
    abort.abort(new Error('reservation_lost'))
  }
  const stillActive = () => !state.released && !state.lost
  const refresh = async (strict = false): Promise<boolean> => {
    if (!stillActive()) return false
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
      markLost()
      logEvent('warn', 'agent.run.redis_reservation_lease_lost', {
        user_id: userId,
        session_id: sessionId,
        redis_reservation_key: key,
      })

      return false
    }
    if (refreshed !== 1) {
      if (strict && !state.released) {
        logEvent('warn', 'agent.run.redis_reservation_verify_unconfirmed', {
          user_id: userId,
          session_id: sessionId,
          redis_reservation_key: key,
        })
      }

      return false
    }

    return stillActive()
  }

  const timer = setInterval(() => {
    void refresh(false).catch((err: unknown) => {
      logError('agent.run.redis_reservation_refresh_failed', err, {
        user_id: userId,
        session_id: sessionId,
        redis_reservation_key: key,
      })
    })
  }, heartbeatMs)

  return attachReservationHandle(
    async () => {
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
    },
    {
      token,
      signal: abort.signal,
      isLost: () => state.lost,
      verify: () => refresh(true).catch(() => false),
    },
  )
}
