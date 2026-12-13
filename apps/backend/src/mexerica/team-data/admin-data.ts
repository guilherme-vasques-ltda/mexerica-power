// What the server's own operators leave behind, for the registry: the admin access record and
// who may open the management area (MEP-557).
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
]
