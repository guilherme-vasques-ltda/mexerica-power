import { publicLinks } from '../drive/public-link-store'

import { eraseAccountStorage, eraseTeamStorage } from './storage-data'

import type { TeamDataEntry } from './registry'

export const DRIVE_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_drive_documents',
  holds:
    'Drive document metadata, revision pointers, publication, grants, project source revisions, review invitations and access times and comment authorship',
  exported: false,
  why: 'Storage bytes and their private access rules stay out of team ZIPs',
  eraseTeam: eraseTeamStorage,
  eraseAccount: eraseAccountStorage,
}

export const DRIVE_LINKS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_drive_public_links',
  holds: 'The public links people made for Drive files, documents and folders',
  exported: false,
  why: 'A link opens its item to anyone who holds it',
  eraseTeam: (teamId) => publicLinks().deleteMany({ teamId: teamId.toLowerCase() }),
  eraseAccount: (userId) => publicLinks().deleteMany({ createdBy: userId }),
}
