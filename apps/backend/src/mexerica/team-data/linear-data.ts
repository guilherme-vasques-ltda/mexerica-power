// Linear accounts (MEP-1325), for the registry: each holds a key the person pasted, so none is
// exported; deleting a team or an account removes them with the sealed key.
import { eraseWhere } from '../linear/connections'

import type { TeamDataEntry } from './registry'

export const LINEAR_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_linear_keys',
    holds:
      "Each person's own Linear accounts by pasted key in a team: the encrypted key, its last 4 characters, the Linear user and organization, the name shown in the app and whether the key needs reconnecting",
    exported: false,
    why: 'A connection to another service is a credential',
    eraseTeam: (teamId: string) => eraseWhere({ teamId }),
    eraseAccount: (userId: string) => eraseWhere({ userId }),
  },
  {
    collection: 'mexerica_linear_grants',
    holds:
      'What each Bot of a person may do on each Linear account in a team, and the default for a Bot without its own row',
    exported: false,
    why: 'Permissions tied to Linear accounts are erased with them',
    eraseTeam: (teamId: string) => eraseWhere({ teamId }),
    eraseAccount: (userId: string) => eraseWhere({ userId }),
  },
]
