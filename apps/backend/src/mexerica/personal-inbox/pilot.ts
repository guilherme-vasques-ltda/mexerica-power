// Which teams have the personal Inbox. In a team taken off the list nothing is read or noted for the
// accounts already connected; they stay, and count as signed out until the team is back.
import { config } from '@/config'

import type { InboxAccountRow } from './store'

export function teamHasInbox(teamId: string): boolean {
  const { enabled, everyone, teams } = config.mexericaPersonalInbox

  return enabled && (everyone || teams.includes(teamId))
}

export const inUse = ({ status, teamId }: Pick<InboxAccountRow, 'status' | 'teamId'>) =>
  status === 'active' && teamHasInbox(teamId)
