// What one-time checks (MEP-1554) keep, for the registry.
import { scheduledChecks } from '../scheduled-gate/once/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const SCHEDULED_CHECKS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_scheduled_checks',
    holds: 'The one-time checks each person scheduled or was proposed, and how each one ended',
    exported: false,
    why: 'A check waits on a reminder of this server, and those are not migrated either',
    eraseTeam: (teamId) => scheduledChecks().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => scheduledChecks().deleteMany({ userId }),
    expiresWithin: '30 days after the check was due',
  },
]
