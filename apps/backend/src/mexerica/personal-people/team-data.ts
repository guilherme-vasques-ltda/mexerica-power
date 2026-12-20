import { eraseAccountPersonalPeople, eraseTeamPersonalPeople } from './store'

import type { TeamDataEntry } from '../team-data/registry'

export const PERSONAL_PEOPLE_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_personal_people_v1',
  holds:
    'A person’s private people records with contact, named dates, routines, and write receipts',
  exported: false,
  why: 'These records belong to one person on this server, not to the team',
  eraseTeam: eraseTeamPersonalPeople,
  eraseAccount: eraseAccountPersonalPeople,
}
