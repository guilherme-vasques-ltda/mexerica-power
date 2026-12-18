// Google Calendar connections (MEP-1073), for the registry: each is a personal credential, so none
// is exported; deleting a team or an account revokes them at Google and removes them.
import { eraseWhere } from '../google-calendar/connections'

import type { TeamDataEntry } from './registry'

const erase = {
  eraseTeam: (teamId: string) => eraseWhere({ teamId }),
  eraseAccount: (userId: string) => eraseWhere({ userId }),
}

export const GOOGLE_CALENDAR_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_google_calendar_connections',
    holds:
      "Each person's own Google account connected for their calendar in a team, with its encrypted grant, label and the calendars hidden from Bots",
    exported: false,
    why: 'A connection to another service is a credential',
    ...erase,
  },
  {
    collection: 'mexerica_google_calendar_pending',
    holds: 'Google Calendar connections started and not finished',
    exported: false,
    why: 'Work in progress against another service',
    expiresWithin: '10 minutes, then a day for the sweep to revoke an unclaimed grant',
    ...erase,
  },
]
