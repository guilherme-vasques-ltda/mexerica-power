// What the usage record keeps, for the registry: one event per use of a metered service.
import { eraseAccountUsage, usageEvents } from '../metering/events'

import { MEETINGS_TEAM_DATA } from './meetings-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const METERING_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_usage_events',
    holds:
      'One record per use of a metered service: who, team, Bot, service, units and estimated cost',
    exported: false,
    why: 'Usage record of the source server',
    eraseTeam: (teamId) => usageEvents().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: eraseAccountUsage,
    expiresWithin: '13 months',
  },
  ...MEETINGS_TEAM_DATA,
]
