// The machine stock and its orders, for the registry. Neither travels in a team ZIP. A deleted
// team's order goes; the machine it held stays held, so it is never offered again unchecked.
import { STOCK_MACHINES, STOCK_ORDERS, stockOrders } from '../cloud-stock/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './types'

export const CLOUD_STOCK_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: STOCK_MACHINES,
    holds: 'The operator’s prepared machines, their size and last report',
    exported: false,
    why: 'Belongs to the server’s operator, not to a team',
    keptBecause: 'A machine names no person and no team',
  },
  {
    collection: STOCK_ORDERS,
    holds: 'Which team ordered a computer, and who placed the order',
    exported: false,
    why: 'An order of this server',
    eraseTeam: (teamId) => stockOrders().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      stockOrders().updateMany({ userId: sameTeam(userId) }, { $set: { userId: '' } }),
  },
]
