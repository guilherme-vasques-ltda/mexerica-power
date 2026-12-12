// What BERGA's routing keeps, for the team-data registry (MEP-422).
import { routePolicies, routeReceipts } from './routing-policy'

import type { TeamDataEntry } from '../team-data/registry'

export const BERGA_ROUTING_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_berga_route_policies',
    holds:
      "Each owner's rule for where their Bots run BERGA's work: machines, models and monthly ceilings",
    exported: false,
    why: "A setting of the person's own Bots, tied to their own machines",
    eraseTeam: (teamId) => routePolicies().deleteMany({ teamId }),
    eraseAccount: (userId) => routePolicies().deleteMany({ userId }),
  },
  {
    collection: 'mexerica_berga_route_receipts',
    holds: 'Which machine and model each step BERGA delegated ran on, and why; never the prompt',
    exported: false,
    why: 'A record of use that counts against the monthly ceiling',
    eraseTeam: (teamId) => routeReceipts().deleteMany({ teamId }),
    eraseAccount: (userId) => routeReceipts().deleteMany({ userId }),
    expiresWithin: '400 days',
  },
]
