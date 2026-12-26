import { prototypes } from '../prototypes/store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const PROTOTYPES_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_prototypes',
  holds: 'The interactive pages a Bot made: title, versions and which Drive file holds each',
  exported: false,
  why: 'It points to files of the Bot’s Drive, which stay out of team ZIPs',
  eraseTeam: (teamId) => prototypes().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => prototypes().deleteMany({ userId }),
}
