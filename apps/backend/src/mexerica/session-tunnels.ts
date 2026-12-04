import { ObjectId } from 'mongodb'

import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { parseJson } from '@/lib/agent/devices/local-runtime/protocol'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'

export const SESSION_TUNNEL_CLOSE_REVOKED = 4003
/** How often an open tunnel checks its session again, for a revocation the bus did not deliver. */
export const SESSION_TUNNEL_RECHECK_MS = 30_000
/** How long an open tunnel may go without a check that succeeds before it must reconnect. */
export const SESSION_TUNNEL_MAX_UNVERIFIED_MS = 75_000

/** The sign-in sessions that ended, by id. */
type RevokedSessions = { sessionIds: string[] }

const revokedChannel = (userId: string) => `mexerica:sessions-revoked:${userId}`

/** A session id as authentication reports it, so a revocation matches whatever case it was sent in. */
export const canonicalSessionId = (id: string) => new ObjectId(id).toHexString()

/**
 * Ends, on every replica, the runtime tunnels these revoked sign-in sessions
 * opened, and only those. Pub/sub keeps nothing, so a message that fails or is missed is
 * caught by the tunnel's own recheck (guardSessionTunnel).
 */
export async function closeSessionTunnels(
  userId: string,
  sessionIds: string[],
  bus: TunnelBus = tunnelBus(),
): Promise<void> {
  const message: RevokedSessions = { sessionIds: sessionIds.map(canonicalSessionId) }

  await bus.publish(revokedChannel(userId), JSON.stringify(message)).catch((error: unknown) => {
    logError('mexerica.session_tunnels.publish_failed', error, { user_id: userId })
  })
}

/** Whether the sign-in session still exists and has not expired. */
export async function sessionIsLive(userId: string, sessionId: string): Promise<boolean> {
  if (!ObjectId.isValid(sessionId)) return false
  const found = await db()
    .collection('user_sessions')
    .findOne(
      { _id: new ObjectId(sessionId), userId, expiresAt: { $gt: new Date() } },
      { projection: { _id: 1 } },
    )

  return found !== null
}

export type SessionTunnelGuard = {
  /** False when the tunnel must not open: its session is gone, or was confirmed too late. */
  live: boolean
  /** Why it must not open, when live is false. */
  reason?: SessionTunnelEnd
  stop(): void
}

/** Why a guarded tunnel ends: its session is confirmed gone, or could not be confirmed for too long. */
export type SessionTunnelEnd = 'revoked' | 'unverified'

/** Time for the unconfirmed deadline; tests pass a fake one to hit its exact instant. */
export type SessionTunnelClock = {
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

const realClock: SessionTunnelClock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>)
  },
}

/**
 * Watches the sign-in session a runtime tunnel opened with: subscribes to its
 * revocation first, then checks the session is still live, so a revocation
 * cannot fall between the two. While the tunnel is open it checks again every
 * recheckMs, one check at a time, which ends it as 'revoked' when the session
 * expired or a revocation message was lost. Recovery depends on a check that
 * succeeds: a deadline timer, armed maxUnverifiedMs after the start of the last
 * check that confirmed the session, ends the tunnel as 'unverified' for the
 * client to reconnect, even when a check never returns, and a confirmation that
 * arrives after it renews nothing; an opening check that confirms only after
 * the deadline refuses the tunnel as 'unverified'. Aborting signal (the socket closed) releases
 * everything at once, without waiting for the opening check. onEnd runs once.
 */
export async function guardSessionTunnel(
  userId: string,
  sessionId: string,
  onEnd: (reason: SessionTunnelEnd) => void,
  options: {
    bus?: TunnelBus
    isLive?: (userId: string, sessionId: string) => Promise<boolean>
    recheckMs?: number
    maxUnverifiedMs?: number
    signal?: AbortSignal
    clock?: SessionTunnelClock
  } = {},
): Promise<SessionTunnelGuard> {
  const isLive = options.isLive ?? sessionIsLive
  const recheckMs = options.recheckMs ?? SESSION_TUNNEL_RECHECK_MS
  const maxUnverifiedMs = options.maxUnverifiedMs ?? SESSION_TUNNEL_MAX_UNVERIFIED_MS
  const clock = options.clock ?? realClock
  let ended = false
  const timer: { recheck?: ReturnType<typeof setInterval>; deadline?: unknown } = {}
  let unsubscribe = () => {}
  const stop = () => {
    ended = true
    clearInterval(timer.recheck)
    clock.clearTimeout(timer.deadline)
    unsubscribe()
  }
  const end = (reason: SessionTunnelEnd) => {
    if (ended) return
    stop()
    onEnd(reason)
  }
  const gone = { live: false, reason: 'revoked' as const, stop }

  if (options.signal?.aborted) return gone
  const aborted = new Promise<false>((resolve) => {
    options.signal?.addEventListener(
      'abort',
      () => {
        stop()
        resolve(false)
      },
      { once: true },
    )
  })
  const subscribing = (options.bus ?? tunnelBus()).subscribe(revokedChannel(userId), (raw) => {
    const revoked = parseJson<RevokedSessions>(raw)

    if (revoked?.sessionIds?.includes(sessionId)) end('revoked')
  })
  const subscribed = await Promise.race([subscribing, aborted])

  if (subscribed === false) {
    subscribing.then(
      (late) => {
        late()
      },
      () => undefined,
    )

    return gone
  }
  unsubscribe = subscribed
  let deadlineAt = 0
  const confirmed = (checkedAt: number) => {
    if (ended || clock.now() >= deadlineAt) return
    deadlineAt = checkedAt + maxUnverifiedMs
    clock.clearTimeout(timer.deadline)
    timer.deadline = clock.setTimeout(() => {
      end('unverified')
    }, deadlineAt - clock.now())
  }

  try {
    const openedAt = clock.now()

    if (!(await Promise.race([isLive(userId, sessionId), aborted])) || ended) {
      stop()

      return gone
    }
    if (clock.now() >= openedAt + maxUnverifiedMs) {
      stop()

      return { live: false, reason: 'unverified', stop }
    }
    deadlineAt = Number.POSITIVE_INFINITY
    confirmed(openedAt)
  } catch (error) {
    stop()
    throw error
  }
  let checking = false

  timer.recheck = setInterval(() => {
    if (checking) return
    checking = true
    const checkedAt = clock.now()

    isLive(userId, sessionId)
      .then(
        (live) => {
          if (live) confirmed(checkedAt)
          else end('revoked')
        },
        (error: unknown) => {
          logError('mexerica.session_tunnels.recheck_failed', error, { user_id: userId })
        },
      )
      .finally(() => {
        checking = false
      })
  }, recheckMs)

  return { live: true, stop }
}
