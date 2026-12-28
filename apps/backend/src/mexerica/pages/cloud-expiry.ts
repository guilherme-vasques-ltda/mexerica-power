import { getTeamMembership } from '@/lib/identity'
import { isTeamIdShape } from '@/lib/team-id'

import { customerSubscription } from '../cloud-customer/status'

export async function pageCloudUntil(owner: string, teamId?: string) {
  if (!teamId || !isTeamIdShape(teamId) || !(await getTeamMembership(owner, teamId))) return

  const now = new Date()
  const subscription = await customerSubscription(teamId, 0, now)

  if (subscription?.status !== 'active' && subscription?.status !== 'ending') return

  const until = Math.floor(Date.parse(subscription.periodEnd ?? '') / 1000)

  if (until > Math.floor(now.getTime() / 1000)) return until
}
