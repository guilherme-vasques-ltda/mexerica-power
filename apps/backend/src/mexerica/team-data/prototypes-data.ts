import { eraseAccountPages, eraseTeamPages } from '../pages/erase'

import type { TeamDataEntry } from './registry'

export const PROTOTYPES_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_prototypes',
  holds:
    'The interactive pages a Bot made: title, versions and which Drive file holds each. Erasing it takes the published ones off the web',
  exported: false,
  why: 'It points to files of the Bot’s Drive, which stay out of team ZIPs',
  eraseTeam: (teamId) => eraseTeamPages(teamId),
  eraseAccount: (userId) => eraseAccountPages(userId),
}
