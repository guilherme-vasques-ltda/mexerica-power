// The personal Inbox, for the registry: the tokens are credentials and the marks only name items
// that stay at their source, so nothing is exported. Deleting a team or an account removes them.
import { eraseWhere } from '../personal-inbox/accounts'

import type { TeamDataEntry } from './types'

const erasers = {
  exported: false as const,
  eraseTeam: (teamId: string) => eraseWhere({ teamId }),
  eraseAccount: (userId: string) => eraseWhere({ userId }),
}

export const PERSONAL_INBOX_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_inbox_accounts',
    holds:
      "Each person's own Slack and Asana accounts in a team: the encrypted tokens and the names of the account, person and workspace",
    why: 'A connection to another service is a credential',
    ...erasers,
  },
  {
    collection: 'mexerica_inbox_pending',
    holds: 'Personal Inbox sign-ins in progress, with encrypted secrets',
    why: 'A sign-in in progress lasts minutes',
    expiresWithin: '20 minutes',
    ...erasers,
  },
  {
    collection: 'mexerica_inbox_marks',
    holds: 'What each person read, dismissed or snoozed in their Inbox: ids, versions and times',
    why: 'It depends on a connection that is not exported',
    ...erasers,
  },
]
