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
  /** False when the session was already gone: the tunnel must not open. */
  live: boolean
  stop(): void
}

/** Why a guarded tunnel ends: its session is confirmed gone, or could not be confirmed for too long. */
export type SessionTunnelEnd = 'revoked' | 'unverified'

/**
 * Watches the sign-in session a runtime tunnel opened with: subscribes to its
 * revocation first, then checks the session is still live, so a revocation
 * cannot fall between the two. While the tunnel is open it checks again every
 * recheckMs, which ends it when the session expires or a revocation message
 * was lost. Recovery depends on a check that succeeds: when none has for
 * maxUnverifiedMs (the database failing or not answering), the tunnel ends as
 * 'unverified', for the client to reconnect and be checked again. One check
 * runs at a time, and the deadline counts from the last success, so a check
 * that never returns still ends the tunnel. onEnd runs once.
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
  } = {},
): Promise<SessionTunnelGuard> {
  const isLive = options.isLive ?? sessionIsLive
  const recheckMs = options.recheckMs ?? SESSION_TUNNEL_RECHECK_MS
  const maxUnverifiedMs = options.maxUnverifiedMs ?? SESSION_TUNNEL_MAX_UNVERIFIED_MS
  let ended = false
  const timer: { recheck?: ReturnType<typeof setInterval> } = {}
  let unsubscribe = () => {}
  const stop = () => {
    ended = true
    clearInterval(timer.recheck)
    unsubscribe()
  }
  const end = (reason: SessionTunnelEnd) => {
    if (ended) return
    stop()
    onEnd(reason)
  }

  unsubscribe = await (options.bus ?? tunnelBus()).subscribe(revokedChannel(userId), (raw) => {
    const revoked = parseJson<RevokedSessions>(raw)

    if (revoked?.sessionIds?.includes(sessionId)) end('revoked')
  })
  try {
    if (!(await isLive(userId, sessionId))) {
      stop()

      return { live: false, stop }
    }
  } catch (error) {
    stop()
    throw error
  }
  if (ended) return { live: false, stop }
  let verifiedAt = Date.now()
  let checking = false

  timer.recheck = setInterval(() => {
    if (Date.now() - verifiedAt > maxUnverifiedMs) {
      end('unverified')

      return
    }
    if (checking) return
    checking = true
    isLive(userId, sessionId)
      .then(
        (live) => {
          if (live) verifiedAt = Date.now()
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
