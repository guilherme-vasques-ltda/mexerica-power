// What the server's own operators leave behind, for the registry: the admin access record and
// who may open the management area (MEP-557).
import { forgetGestaoTarget } from '../gestao/audit'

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
      "Who may open the server's management area: the identity provider's ids, a role and the grant's dates",
    exported: false,
    why: 'Access list of the server operators, not of any team',
    keptBecause:
      'It belongs to the server operators, not to a team or a Mexerica account; a grant ends by revocation or its end date',
  },
  {
    collection: 'mexerica_gestao_audit',
    holds:
      'Each request to the management area: operator, action, an internal id of the account or team it read, outcome and date',
    exported: false,
    why: 'Access record of the server operators',
    keptBecause:
      'It is the security record of who read what; an erased account or team loses its link, and the rest expires on its own',
    expiresWithin: '13 months',
    eraseTeam: (teamId) => forgetGestaoTarget('team', teamId),
    eraseAccount: (userId) => forgetGestaoTarget('account', userId),
  },
]
