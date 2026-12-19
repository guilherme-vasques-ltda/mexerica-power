// Otto accounts (MEP-1289), for the registry: each holds the person's own key, so none is
// exported; deleting a team or an account removes them here (the key stays valid at Otto until
// the person deletes it there).
import { eraseWhere } from '../otto/connections'

import type { TeamDataEntry } from './registry'

const erase = {
  eraseTeam: (teamId: string) => eraseWhere({ teamId }),
  eraseAccount: (userId: string) => eraseWhere({ userId }),
}

export const OTTO_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_otto_connections',
    holds:
      "Each person's own Otto accounts in a team: the encrypted key, a name, the Otto account name and e-mail, the linked social profiles and the Bots allowed",
    exported: false,
    why: 'A connection to another service is a credential',
    ...erase,
  },
  {
    collection: 'mexerica_otto_confirmations',
    holds: 'Publications and schedules a Bot showed and is waiting for the person to confirm',
    exported: false,
    why: 'Short-lived approval state',
    expiresWithin: '30 minutes',
    ...erase,
  },
]
