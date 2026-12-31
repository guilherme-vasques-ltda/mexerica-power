// A team MCP server holds the team's own secrets, so only its administrators select one. The owner's
// role is read again whenever a conversation uses it. In a job the owner shared, a teammate's turn
// uses the servers only if the owner said so for that Agent, off until then.
import { recordAgentEvent } from '@/lib/agent/db/events'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

/** Where the owner's choice is kept: the Agent whose servers the conversation uses. */
type Source = { teammatesMcp?: boolean }

const ROLE_REASON =
  'the owner of the conversation is not a team administrator now. The choice is kept, and the ' +
  'server comes back with the role.'
const TEAMMATE_REASON =
  'only the owner of this conversation can use it for now. Tell the person writing to ask them: ' +
  'they can turn it on in the settings of the Agent, for teammates to use it too.'

const isAdministrator = async (userId: string, teamId: string) =>
  (await getTeamMembership(userId, teamId))?.role === 'ADMINISTRATOR'

/** Whether whoever writes may use the servers, given that the owner may. */
const mayWrite = async (
  source: Source,
  teamId: string,
  ownerUserId: string,
  senderUserId: string,
) =>
  senderUserId === ownerUserId ||
  (source.teammatesMcp === true && (await getTeamMembership(senderUserId, teamId)) !== null)

export async function mayUseTeamMcp(
  source: Source,
  teamId: string,
  ownerUserId: string,
  senderUserId = ownerUserId,
): Promise<boolean> {
  return (
    (await mayWrite(source, teamId, ownerUserId, senderUserId)) &&
    (await isAdministrator(ownerUserId, teamId))
  )
}

/** Why a turn goes without the conversation's servers, for its Agent; null when it has them. */
export async function teamMcpLeftOut(
  source: Source,
  teamId: string,
  ownerUserId: string,
  senderUserId = ownerUserId,
): Promise<string | null> {
  if (!(await mayWrite(source, teamId, ownerUserId, senderUserId))) return TEAMMATE_REASON

  return (await isAdministrator(ownerUserId, teamId)) ? null : ROLE_REASON
}

/** `access` without its team MCP servers unless `mayUseTeamMcp`. */
export async function withAdminOnlyMcp<T extends { mcpServerIds?: string[] }>(
  access: T,
  source: Source,
  teamId: string,
  ownerUserId: string,
  senderUserId: string,
): Promise<T> {
  if (
    !access.mcpServerIds?.length ||
    (await mayUseTeamMcp(source, teamId, ownerUserId, senderUserId))
  )
    return access

  return { ...access, mcpServerIds: [] }
}

/** The owner lets teammates use the servers of this Agent in the jobs they share, or no longer. */
export async function setTeammatesMcp(
  sessionId: string,
  userId: string,
  teamId: string,
  value: boolean,
): Promise<boolean> {
  if (value && !(await isAdministrator(userId, teamId)))
    throw new AppError(403, 'forbidden', 'Only a team administrator can share team MCP servers')
  const { matchedCount } = await agentConversations().updateOne(
    { sessionId, userId, teamId, kind: { $ne: 'channel' }, avatar: { $exists: true } },
    value ? { $set: { teammatesMcp: true } } : { $unset: { teammatesMcp: '' } },
  )

  if (matchedCount)
    recordAgentEvent({
      conversationId: sessionId,
      event: 'teammates_mcp.updated',
      userId,
      data: { allowed: value },
    })

  return matchedCount > 0
}
