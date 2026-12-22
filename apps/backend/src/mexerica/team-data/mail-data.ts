// Mail accounts (MEP-1587), for the registry: each holds a sealed credential, so none is exported.
import { ACCOUNTS, eraseMailAccounts } from '../mail/accounts'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

export const MAIL_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: ACCOUNTS,
    holds:
      "Each person's own mail accounts in a team: address, name and color shown in the app, mail servers, user name, the password sealed with the server key and whether it needs reconnecting",
    exported: false,
    why: 'A connection to another service is a credential; the person connects it again',
    eraseTeam: (teamId) => eraseMailAccounts({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => eraseMailAccounts({ ownerUserId: userId }),
  },
]
