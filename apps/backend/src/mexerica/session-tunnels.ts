import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { parseJson } from '@/lib/agent/devices/local-runtime/protocol'
import { logError } from '@/lib/observability'

import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'

export const SESSION_TUNNEL_CLOSE_REVOKED = 4003

/** Which of a person's sign-in sessions ended: one, all but one, or every one. */
export type RevokedSessions = { sessionId: string } | { except: string } | Record<string, never>

const revokedChannel = (userId: string) => `mexerica:sessions-revoked:${userId}`

function covers(revoked: RevokedSessions, sessionId: string): boolean {
  if ('sessionId' in revoked) return revoked.sessionId === sessionId
  if ('except' in revoked) return revoked.except !== sessionId

  return true
}

/**
 * Ends, on every replica, the runtime tunnels the revoked sign-in sessions
 * opened: revoking a session must not leave its computer reachable until it
 * reconnects. The sessions are already gone, so a bus that fails is logged.
 */
export async function closeSessionTunnels(
  userId: string,
  revoked: RevokedSessions,
  bus: TunnelBus = tunnelBus(),
): Promise<void> {
  await bus.publish(revokedChannel(userId), JSON.stringify(revoked)).catch((error: unknown) => {
    logError('mexerica.session_tunnels.publish_failed', error, { user_id: userId })
  })
}

/** Calls onRevoked when the sign-in session that opened a tunnel is revoked; resolves to a stop. */
export async function watchSessionRevocation(
  userId: string,
  sessionId: string,
  onRevoked: () => void,
  bus: TunnelBus = tunnelBus(),
): Promise<() => void> {
  return await bus.subscribe(revokedChannel(userId), (raw) => {
    const revoked = parseJson<RevokedSessions>(raw)

    if (revoked && covers(revoked, sessionId)) onRevoked()
  })
}
