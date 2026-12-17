// Berga's connections (MEP-983). With full access Berga starts with every connection and computer
// its owner has now or adds later (the "All" choices a new Bot gets), and the owner edits them
// in the panel like a Bot's. Custom MCP servers stay opt-in, as for any Bot.
import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { bergaFullAccess } from './full-access'
import { BERGA_SOURCE } from './marker'
import { emptyBergaCredentials } from './permissions'

import type { AgentCredentialAccess } from '@/lib/agent/db/credential-access'
import type { AgentConversation } from '@/lib/agent/db/shared'

/** Every connection and computer of the owner, current and future. */
export function ownerBergaCredentials(userId: string): AgentCredentialAccess {
  return { ...emptyBergaCredentials(userId), allCredentials: true, allDevices: true }
}

/** What a new Berga is created with: the owner's connections with full access, none without. */
export function newBergaCredentials(userId: string): AgentCredentialAccess {
  return bergaFullAccess() ? ownerBergaCredentials(userId) : emptyBergaCredentials(userId)
}

// The empty selection is written in the same instant as the chat; an owner's edit comes later.
const CREATION_WINDOW_MS = 60_000

/**
 * Whether `berga` still holds the empty selection it was created with. Before full access the
 * panel could not change Berga's connections, so an empty selection stamped with the chat's own
 * creation time is the server's, never the owner's choice.
 */
export function createdWithoutConnections(
  berga: Pick<AgentConversation, 'createdAt' | 'credentialAccess'>,
): boolean {
  const access = berga.credentialAccess

  if (!access || access.allCredentials || access.allDevices) return false
  if (Object.values(access).some((value) => Array.isArray(value) && value.length > 0)) return false
  const stamped = new Date(access.updatedAt).getTime() - new Date(berga.createdAt).getTime()

  return Number.isFinite(stamped) && Math.abs(stamped) < CREATION_WINDOW_MS
}

/**
 * With full access, a Berga still holding its creation-time empty selection takes the owner's
 * connections. Run at startup; an owner's own edit is never replaced.
 */
export async function grantOwnerConnections(): Promise<void> {
  if (!bergaFullAccess()) return
  try {
    const bergas = await agentConversations()
      .find(
        { 'metadata.source': BERGA_SOURCE },
        { projection: { _id: 1, userId: 1, createdAt: 1, credentialAccess: 1 } },
      )
      .toArray()
    let granted = 0

    for (const berga of bergas) {
      if (!createdWithoutConnections(berga)) continue
      const result = await agentConversations().updateOne(
        {
          _id: berga._id,
          'metadata.source': BERGA_SOURCE,
          'credentialAccess.updatedAt': berga.credentialAccess?.updatedAt,
        },
        { $set: { credentialAccess: ownerBergaCredentials(berga.userId) } },
      )

      granted += result.modifiedCount
    }
    if (granted) logEvent('info', 'mexerica.berga.connections_granted', { count: granted })
  } catch (error) {
    logError('mexerica.berga.connections_grant_failed', error)
  }
}
