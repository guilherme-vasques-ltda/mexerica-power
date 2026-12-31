// A team MCP server holds the team's own secrets, so only its administrators select one. The role is
// read again whenever a conversation uses it, for everyone the request acts for.
import { getTeamMembership } from '@/lib/identity'

/** Said to the Agent when a server is left out of its turn. */
export const ADMIN_ONLY_REASON =
  'the person sending the message and the owner of the conversation must both be team ' +
  'administrators. The choice is kept, and the server comes back with the role.'

export async function mayUseTeamMcp(
  teamId: string,
  principals: readonly string[],
): Promise<boolean> {
  for (const userId of new Set(principals))
    if ((await getTeamMembership(userId, teamId))?.role !== 'ADMINISTRATOR') return false

  return true
}

/** `access` without its team MCP servers unless everyone it acts for may use them now. */
export async function withAdminOnlyMcp<T extends { mcpServerIds?: string[] }>(
  access: T,
  teamId: string,
  principals: readonly string[],
): Promise<T> {
  if (!access.mcpServerIds?.length || (await mayUseTeamMcp(teamId, principals))) return access

  return { ...access, mcpServerIds: [] }
}
