import { eraseAccountPersonalNotes, eraseTeamPersonalNotes } from './store'

import type { TeamDataEntry } from '../team-data/registry'

export const PERSONAL_NOTES_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_personal_notes_v1',
  holds:
    'A person’s private notes with title, text, category, color, pin and archive marks, and last write receipt',
  exported: false,
  why: 'These notes belong to one person on this server, not to the team',
  eraseTeam: eraseTeamPersonalNotes,
  eraseAccount: eraseAccountPersonalNotes,
}
