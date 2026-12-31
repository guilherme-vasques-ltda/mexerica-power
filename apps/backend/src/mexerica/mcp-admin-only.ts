// A team MCP server holds the team's own secrets, so only its administrators select one. The owner's
// role is read again whenever a conversation uses it; whoever writes there only has to be in the team.
import { getTeamMembership } from '@/lib/identity'

/** Said to the Agent when a server is left out of its turn. */
export const ADMIN_ONLY_REASON =
  'the owner of the conversation must be a team administrator, and whoever writes must be in the ' +
  'team. The choice is kept, and the server comes back with the role.'

export async function mayUseTeamMcp(
  teamId: string,
  ownerUserId: string,
  senderUserId = ownerUserId,
): Promise<boolean> {
  if ((await getTeamMembership(ownerUserId, teamId))?.role !== 'ADMINISTRATOR') return false

  return senderUserId === ownerUserId || (await getTeamMembership(senderUserId, teamId)) !== null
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
