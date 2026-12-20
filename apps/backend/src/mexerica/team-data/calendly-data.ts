// Calendly accounts (MEP-1286), for the registry: each holds a key the person pasted, so none is
// exported; deleting a team or an account removes them with the sealed key.
import { eraseWhere } from '../calendly/connections'

import { GOOGLE_CALENDAR_TEAM_DATA } from './google-calendar-data'

import type { TeamDataEntry } from './registry'

export const CALENDLY_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_calendly_connections',
    holds:
      "Each person's own Calendly accounts in a team: the encrypted key, its last 4 characters, the account's name and e-mail, the name shown in the app and what each Bot may do",
    exported: false,
    why: 'A connection to another service is a credential',
    eraseTeam: (teamId: string) => eraseWhere({ teamId }),
    eraseAccount: (userId: string) => eraseWhere({ userId }),
  },
]

/** The calendars' data in the registry: the Google Calendar's, then Calendly's. */
export const CALENDAR_TEAM_DATA: TeamDataEntry[] = [
  ...GOOGLE_CALENDAR_TEAM_DATA,
  ...CALENDLY_TEAM_DATA,
]
