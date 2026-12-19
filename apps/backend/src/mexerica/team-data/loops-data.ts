// What Loops (MEP-994) keep, for the registry: the checks each person's Bots scheduled on themselves.
import { loops } from '../loops/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const LOOPS_TEAM_DATA: TeamDataEntry[] = [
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
