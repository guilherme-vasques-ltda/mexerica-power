// GitHub account rules, for the registry (MEP-1351).
import { db } from '@/lib/db'

import type { TeamDataEntry } from './registry'

const rules = () =>
  db().collection<{ _id: string; teamId: string; userId: string }>('mexerica_github_account_rules')

export const GITHUB_ACCOUNT_RULES_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_github_account_rules',
    holds: 'Which GitHub account each member uses for an owner or repository',
    exported: false,
    why: 'Each rule names a connected GitHub account, and connections are not migrated',
    eraseTeam: (teamId) => rules().deleteMany({ teamId }),
    eraseAccount: (userId) => rules().deleteMany({ userId }),
  },
]
