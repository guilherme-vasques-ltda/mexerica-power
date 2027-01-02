import { getMyTeams, getTeamMembership } from '@/lib/identity/teams'

/**
 * What a person's own history covers, as a filter on its team: the one asked for, or every team
 * they are in now and what has no team. A team they left comes back when they return to it.
 */
export async function inCurrentTeams(userId: string, teamId: string | undefined) {
  return teamId ?? { $in: [null, ...(await getMyTeams(userId)).map((team) => team.id)] }
}

/** Nothing of a team opens for someone who is not in it now; what has no team is its owner's. */
export const inTeamOf = async (userId: string, { teamId }: { teamId?: string | null }) =>
  !teamId || (await getTeamMembership(userId, teamId)) !== null
