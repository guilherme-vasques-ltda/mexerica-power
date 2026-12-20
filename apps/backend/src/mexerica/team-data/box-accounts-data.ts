// The team's own cloud machine accounts (E0b), for the registry. The key stays on this server: the
// ZIP lists each account, by provider and name only, for an administrator to connect again. A
// deleted team's accounts go with it; an account is the team's, so a person leaving keeps it.
import { BOX_ACCOUNTS, boxAccountsCollection } from '../box-accounts/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

export const BOX_ACCOUNTS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: BOX_ACCOUNTS,
    holds: 'The team’s accounts with cloud machine providers: name, limits and the sealed key',
    exported: false,
    why: 'An account key is a secret sealed with this server’s key and is never exported',
    reconnect: async (teamId, session) => {
      const accounts = boxAccountsCollection().find(
        { teamId: sameTeam(teamId) },
        { session, projection: { provider: 1, label: 1 } },
      )
      const lines = []

      for await (const account of accounts)
        lines.push({
          category: 'mexerica:box-account',
          sourceId: account._id,
          label: `${account.provider}: ${account.label}`,
          reason: 'Cloud machine account keys stay on the source server',
          nextAction:
            'A team administrator connects the account again under Connectors → Computer accounts',
        })

      return lines
    },
    eraseTeam: (teamId) => boxAccountsCollection().deleteMany({ teamId: sameTeam(teamId) }),
    keptBecause: 'The account belongs to the team, not to the person who connected it',
  },
]
