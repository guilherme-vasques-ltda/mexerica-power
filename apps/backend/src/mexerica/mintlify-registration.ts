import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { dashboardPanelSessionId } from '@/lib/dashboards/panel-principal'
import { dashboardPanels } from '@/models'

import { closeConnectionPolicies, closeConnectionPolicy } from './connection-policy-store'

import type { TeamMcpServer } from '@/lib/mcp/team-servers'
import type { ClientSession } from 'mongodb'

/**
 * A server edited away from Mintlify is an ordinary one again, where a Bot nobody configured may
 * use every tool. At Mintlify that same Bot could at most search, so in the edit's transaction
 * whoever has the server selected starts closed at the new address, until someone allows it there.
 */
export async function closeAfterMintlify(
  { _id, teamId }: Pick<TeamMcpServer, '_id' | 'teamId'>,
  actor: string,
  session: ClientSession,
) {
  const id = _id.toHexString()
  const connection = `mcp:${id}`
  const selected = { 'credentialAccess.mcpServerIds': id }
  const conversations = await agentConversations()
    .find({ teamId, ...selected }, { projection: { sessionId: 1 }, session })
    .toArray()
  const panels = ObjectId.isValid(teamId)
    ? await dashboardPanels()
        .find({ teamId: new ObjectId(teamId), ...selected }, { projection: { _id: 1 }, session })
        .toArray()
    : []

  // Choices made before the server went to Mintlify, by Bots that may select it again later.
  await closeConnectionPolicies([connection], actor, session)
  for (const botId of [
    ...conversations.map(({ sessionId }) => sessionId),
    ...panels.map((panel) => dashboardPanelSessionId(panel._id.toHexString())),
  ])
    await closeConnectionPolicy({ teamId, botId, connection }, actor, session, { create: true })
}
