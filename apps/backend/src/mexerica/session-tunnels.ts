import { ObjectId } from 'mongodb'

import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { parseJson } from '@/lib/agent/devices/local-runtime/protocol'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'

export const SESSION_TUNNEL_CLOSE_REVOKED = 4003
/** How often an open tunnel checks its session again, for a revocation the bus did not deliver. */
export const SESSION_TUNNEL_RECHECK_MS = 30_000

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

/**
 * Watches the sign-in session a runtime tunnel opened with: subscribes to its
 * revocation first, then checks the session is still live, so a revocation
 * cannot fall between the two. While the tunnel is open it checks again every
 * recheckMs, which also ends it when the session expires or a revocation
 * message was lost. onRevoked runs once.
 */
export async function guardSessionTunnel(
  userId: string,
  sessionId: string,
  onRevoked: () => void,
  options: {
    bus?: TunnelBus
    isLive?: (userId: string, sessionId: string) => Promise<boolean>
    recheckMs?: number
  } = {},
): Promise<SessionTunnelGuard> {
  const isLive = options.isLive ?? sessionIsLive
  let ended = false
  let recheck: ReturnType<typeof setInterval> | undefined
  let unsubscribe = () => {}
  const stop = () => {
    ended = true
    clearInterval(recheck)
    unsubscribe()
  }
  const revoke = () => {
    if (ended) return
    stop()
    onRevoked()
  }

  unsubscribe = await (options.bus ?? tunnelBus()).subscribe(revokedChannel(userId), (raw) => {
    const revoked = parseJson<RevokedSessions>(raw)

    if (revoked?.sessionIds?.includes(sessionId)) revoke()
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
  recheck = setInterval(() => {
    isLive(userId, sessionId).then(
      (live) => {
        if (!live) revoke()
      },
      (error: unknown) => {
        logError('mexerica.session_tunnels.recheck_failed', error, { user_id: userId })
      },
    )
  }, options.recheckMs ?? SESSION_TUNNEL_RECHECK_MS)

  return { live: true, stop }
}
