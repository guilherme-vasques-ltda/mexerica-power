import {
  CLOUD_SALE_SIMULATOR_MARKETS,
  simulatorMarkets,
} from '../cloud-sale-simulator/market'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

export const CLOUD_SALE_SIMULATOR_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: CLOUD_SALE_SIMULATOR_MARKETS,
    holds: 'A team billing country selected on the simulator test-offer page',
    exported: false,
    why: 'The market record exists only to test the simulated offer',
    eraseTeam: (teamId) => simulatorMarkets().deleteOne({ _id: sameTeam(teamId) }),
  },
]
