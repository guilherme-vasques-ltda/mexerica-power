// A team MCP server holds the team's own secrets, so only its administrators select one. The owner's
// role is read again whenever a conversation uses it; whoever writes there only has to be in the team.
import { getTeamMembership } from '@/lib/identity'

const ROLE_REASON =
  'the owner of the conversation is not a team administrator now. The choice is kept, and the ' +
  'server comes back with the role.'
// Every call from another person's turn is refused (`selectedCredentialAccess`).
const GUEST_REASON =
  'only the owner of this conversation can use it. Tell the person writing to ask them.'

export async function mayUseTeamMcp(
  teamId: string,
  ownerUserId: string,
  senderUserId = ownerUserId,
): Promise<boolean> {
  if ((await getTeamMembership(ownerUserId, teamId))?.role !== 'ADMINISTRATOR') return false

  return senderUserId === ownerUserId || (await getTeamMembership(senderUserId, teamId)) !== null
}

/** Why a turn goes without the conversation's servers, for its Agent; null when it has them. */
export async function teamMcpLeftOut(
  teamId: string,
  ownerUserId: string,
  senderUserId = ownerUserId,
): Promise<string | null> {
  if (senderUserId !== ownerUserId) return GUEST_REASON

  return (await mayUseTeamMcp(teamId, ownerUserId)) ? null : ROLE_REASON
}

/** `access` without its team MCP servers unless `mayUseTeamMcp`. */
export async function withAdminOnlyMcp<T extends { mcpServerIds?: string[] }>(
  access: T,
  teamId: string,
  ownerUserId: string,
  senderUserId: string,
): Promise<T> {
  if (!access.mcpServerIds?.length || (await mayUseTeamMcp(teamId, ownerUserId, senderUserId)))
    return access

  return { ...access, mcpServerIds: [] }
}
