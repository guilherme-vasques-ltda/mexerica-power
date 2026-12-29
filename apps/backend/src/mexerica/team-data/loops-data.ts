// What Loops (MEP-994) keep, for the registry: the checks each person's Bots scheduled on themselves.
import { goals } from '../goals/store'
import { loops } from '../loops/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const LOOPS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_goals',
    holds: 'A person’s private targets and numerical progress',
    exported: false,
    why: 'Goals read only the personal lists of the account that created them',
    eraseTeam: (teamId) => goals().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => goals().deleteMany({ userId }),
  },
  {
    collection: 'mexerica_loops',
    holds: "The checks each person's Bots scheduled on themselves, and what each check cost",
    exported: false,
    why: 'A loop waits on something in this server; its reminders are not migrated either',
    eraseTeam: (teamId) => loops().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => loops().deleteMany({ userId }),
    expiresWithin: '30 days after the loop ends',
  },
]
