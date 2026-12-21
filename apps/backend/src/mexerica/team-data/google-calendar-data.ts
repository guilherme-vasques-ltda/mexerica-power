// Google Calendar connections (MEP-1073), for the registry: each is a personal credential, so none
// is exported; deleting a team or an account revokes them at Google and removes them.
import { eraseWhere } from '../google-calendar/connections'
import { eraseFeedsWhere } from '../google-calendar/feeds/feeds'

import type { TeamDataEntry } from './registry'

const erase = {
  eraseTeam: (teamId: string) => eraseWhere({ teamId }),
  eraseAccount: (userId: string) => eraseWhere({ userId }),
}

export const GOOGLE_CALENDAR_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_google_calendar_connections',
    holds:
      "Each person's own Google account connected for their calendar in a team, with its encrypted manual grant and separate encrypted Bot consent and grant, label and the calendars hidden from Bots",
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
  {
    collection: 'mexerica_calendar_feeds',
    holds:
      'Calendars each person follows by link in a team: the name, the encrypted link, the host and a fingerprint shown in the app, and whether the last read worked',
    exported: false,
    why: 'A private calendar link often carries a token, so it is treated as a credential',
    eraseTeam: (teamId: string) => eraseFeedsWhere({ teamId }),
    eraseAccount: (userId: string) => eraseFeedsWhere({ userId }),
  },
]
