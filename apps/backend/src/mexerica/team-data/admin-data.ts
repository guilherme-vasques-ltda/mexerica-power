// What the server's own operators leave behind, for the registry: the admin access record and
// who may open the management area (MEP-557).
import { forgetOperator } from '../gestao/operators'

import type { TeamDataEntry } from './registry'

export const ADMIN_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_admin_audit',
    holds: 'Which server admin opened which admin route, when, and its status',
    exported: false,
    why: 'Access record of the source server',
    keptBecause:
      'It is the security record of admin access; it holds only internal ids, a route and a date, and expires on its own',
    expiresWithin: '13 months',
  },
  {
    collection: 'mexerica_gestao_operators',
    holds:
      "Which accounts may open the server's management area: a role, the grant's dates and earlier grants",
    exported: false,
    why: 'Access list of the server operators, not of any team',
    eraseAccount: (userId) => forgetOperator(userId),
  },
]
