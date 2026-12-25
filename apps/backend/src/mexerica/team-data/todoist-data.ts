// Todoist (MEP-1975), for the registry: the tokens are credentials and the pairing only names tasks
// that stay on both sides, so nothing is exported. Deleting a team or an account removes them all.
import { eraseWhere } from '../todoist/connections'

import type { TeamDataEntry } from './types'

const erasers = {
  eraseTeam: (teamId: string) => eraseWhere({ teamId }),
  eraseAccount: (userId: string) => eraseWhere({ userId }),
}

export const TODOIST_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_todoist_connections',
    holds:
      "Each person's own Todoist authorizations in a team: the encrypted tokens, the account's name and e-mail, the chosen projects and what each Bot may do",
    exported: false,
    why: 'A connection to another service is a credential',
    ...erasers,
  },
  {
    collection: 'mexerica_todoist_syncs',
    holds:
      'The sync a person made between a Todoist project and a list of My tasks: ids and hashes of the paired tasks, the titles left out, and both versions of a field while the person decides',
    exported: false,
    why: 'It depends on a connection that is not exported; the tasks themselves stay on both sides',
    ...erasers,
  },
  {
    collection: 'mexerica_todoist_pending',
    holds: 'Todoist sign-ins in progress, with encrypted secrets',
    exported: false,
    why: 'A sign-in in progress lasts minutes',
    expiresWithin: '20 minutes',
    ...erasers,
  },
  {
    collection: 'mexerica_todoist_clients',
    holds: "This server's own registrations at Todoist, encrypted",
    exported: false,
    why: 'Server configuration shared by every team, with no personal data',
    keptBecause: 'It belongs to the server, not to a team or a person',
  },
]
