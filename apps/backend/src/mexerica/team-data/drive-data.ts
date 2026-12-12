import { eraseAccountStorage, eraseTeamStorage } from './storage-data'

import type { TeamDataEntry } from './registry'

export const DRIVE_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_drive_documents',
  holds: 'Drive document metadata, revision pointers, publication, grants and comment authorship',
  exported: false,
  why: 'Storage bytes and their private access rules stay out of team ZIPs',
  eraseTeam: eraseTeamStorage,
  eraseAccount: eraseAccountStorage,
}
