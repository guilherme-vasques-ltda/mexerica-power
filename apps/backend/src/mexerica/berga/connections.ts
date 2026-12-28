// Berga's connections (MEP-983). With full access Berga starts with every connection and computer
// its owner has now or adds later (the "All" choices a new Bot gets), and the owner edits them
// in the panel like a Bot's. Custom MCP servers stay opt-in, as for any Bot.
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import { bergaFullAccess } from './full-access'
import { BERGA_SOURCE } from './marker'

import type { AgentCredentialAccess } from '@/lib/agent/db/credential-access'
import type { AgentConversation } from '@/lib/agent/db/shared'

/** Every connection and computer of the owner, current and future. */
export function ownerBergaCredentials(userId: string): AgentCredentialAccess {
  return { ...noConversationCredentials(userId), allCredentials: true, allDevices: true }
}

/** What a new Berga is created with: the owner's connections with full access, none without. */
export function newBergaCredentials(userId: string): AgentCredentialAccess {
  return bergaFullAccess() ? ownerBergaCredentials(userId) : noConversationCredentials(userId)
}

/**
 * Set once a Berga's connections are its owner's to choose: at creation with full access, or the
 * first time full access settles an older Berga. Before that the person could never edit them,
 * so an unsettled empty selection is the server's own; after it, nothing here touches them again.
 */
export const CONNECTIONS_SETTLED = 'metadata.bergaConnectionsSettled'

type Stored = Pick<AgentConversation, 'sessionId' | 'userId' | 'credentialAccess'>

/** Whether this selection holds no connection, computer or server at all. */
export function withoutConnections(access: AgentConversation['credentialAccess']): boolean {
  if (!access || access.allCredentials || access.allDevices) return false

  return !Object.values(access).some((value) => Array.isArray(value) && value.length > 0)
}

async function settle(berga: Stored): Promise<boolean> {
  const result = await agentConversations().updateOne(
    {
      sessionId: berga.sessionId,
      'metadata.source': BERGA_SOURCE,
      [CONNECTIONS_SETTLED]: { $ne: true },
    },
    {
      $set: {
        [CONNECTIONS_SETTLED]: true,
        ...(withoutConnections(berga.credentialAccess)
          ? { credentialAccess: ownerBergaCredentials(berga.userId) }
          : {}),
      },
    },
  )

  return result.modifiedCount > 0 && withoutConnections(berga.credentialAccess)
}

const unsettled = { 'metadata.source': BERGA_SOURCE, [CONNECTIONS_SETTLED]: { $ne: true } }
const projection = { _id: 0, sessionId: 1, userId: 1, credentialAccess: 1 }

/**
 * Settle one Berga before its owner's first edit with full access, so that edit is never
 * replaced later. A failure stops the edit.
 */
export async function settleBergaConnections(sessionId: string): Promise<void> {
  if (!bergaFullAccess()) return
  const berga = await agentConversations().findOne<Stored>(
    { ...unsettled, sessionId },
    { projection },
  )

  if (berga) await settle(berga)
}

/**
 * With full access, every Berga not yet settled takes its owner's connections when it holds none,
 * and is settled either way. Run at startup; a settled Berga is never touched again.
 */
export async function grantOwnerConnections(): Promise<void> {
  if (!bergaFullAccess()) return
  try {
    const bergas = await agentConversations().find<Stored>(unsettled, { projection }).toArray()
    let granted = 0

    for (const berga of bergas) if (await settle(berga)) granted += 1
    if (granted) logEvent('info', 'mexerica.berga.connections_granted', { count: granted })
  } catch (error) {
    logError('mexerica.berga.connections_grant_failed', error)
  }
}
