import { AppError } from '@/lib/errors'

import { inMembership, membershipIn, teamMembers } from '../composio-departure-marks'

/** The person's current entry in the team, or null when they are not an active member. */
export async function currentEntry(teamId: string, userId: string): Promise<number | null> {
  const membership = membershipIn(await teamMembers(teamId), userId)

  return membership.state === 'active' ? membership.generation : null
}

/** Whether a row was made in the person's current entry in the team. */
export async function stillMember(row: { teamId: string; userId: string; membership?: number }) {
  const membership = membershipIn(await teamMembers(row.teamId), row.userId)

  return membership.state === 'active' && inMembership(row, membership)
}

export const notMember = () =>
  new AppError(403, 'forbidden', 'Only a member of this team can sign in here')
