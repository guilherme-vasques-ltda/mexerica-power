// What the apps' home keeps (MEP-413) and the projects it lists (MEP-500), for the registry.
import { db } from '@/lib/db'

import { INITIATIVE_TEAM_DATA } from '../bot-initiative/store'

import {
  AUTOMATION_LEFT_OUT_TEAM_DATA,
  AUTOMATION_PERMISSIONS_TEAM_DATA,
} from './automation-permissions-data'
import { BERGA_TEAM_DATA } from './berga-data'
import { DELIVERABLE_COMMENTS_TEAM_DATA } from './deliverable-comments-data'
import { DELIVERABLE_CORRECTIONS_TEAM_DATA } from './deliverable-corrections-data'
import { DELIVERABLE_SHORTCUTS_TEAM_DATA } from './deliverable-shortcuts-data'
import { DELIVERABLE_VERSIONS_TEAM_DATA } from './deliverable-versions-data'
import { GATE_READS_TEAM_DATA } from './gate-reads-data'
import { HELD_MESSAGES_TEAM_DATA } from './held-messages-data'
import { IDLE_COMPACTION_TEAM_DATA } from './idle-compaction-data'
import { LOOPS_TEAM_DATA } from './loops-data'
import { DELIVERABLES_TEAM_DATA } from './project-deliverables-data'
import { PROJECT_WIKI_TEAM_DATA } from './project-wiki-data'
import {
  PROJECT_AREA_TEAM_DATA,
  PROJECT_BEGINNINGS_DATA,
  PROJECT_DELETIONS_TEAM_DATA,
  PROJECT_AGENTS_TEAM_DATA,
  PROJECT_TALK_TEAM_DATA,
  PROJECT_FOLDERS_TEAM_DATA,
  PROJECT_LIMITS_TEAM_DATA,
  PROJECT_NOTE_KEYS_TEAM_DATA,
  PROJECT_VAULT_TEAM_DATA,
  PROJECTS_TEAM_DATA,
} from './projects-data'
import { SCHEDULED_CHECKS_TEAM_DATA } from './scheduled-checks-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const sections = () => db().collection('mexerica_bot_sections')
const recents = () => db().collection('mexerica_session_recents')

export const HOME_TEAM_DATA: TeamDataEntry[] = [
  ...BERGA_TEAM_DATA,
  DELIVERABLE_COMMENTS_TEAM_DATA,
  DELIVERABLE_CORRECTIONS_TEAM_DATA,
  DELIVERABLE_SHORTCUTS_TEAM_DATA,
  DELIVERABLE_VERSIONS_TEAM_DATA,
  DELIVERABLES_TEAM_DATA,
  ...PROJECT_WIKI_TEAM_DATA,
  PROJECTS_TEAM_DATA,
  PROJECT_DELETIONS_TEAM_DATA,
  PROJECT_NOTE_KEYS_TEAM_DATA,
  ...PROJECT_AREA_TEAM_DATA,
  ...PROJECT_AGENTS_TEAM_DATA,
  ...PROJECT_TALK_TEAM_DATA,
  PROJECT_VAULT_TEAM_DATA,
  PROJECT_BEGINNINGS_DATA,
  PROJECT_FOLDERS_TEAM_DATA,
  PROJECT_LIMITS_TEAM_DATA,
  ...LOOPS_TEAM_DATA,
  ...INITIATIVE_TEAM_DATA,
  ...SCHEDULED_CHECKS_TEAM_DATA,
  ...GATE_READS_TEAM_DATA,
  AUTOMATION_PERMISSIONS_TEAM_DATA,
  AUTOMATION_LEFT_OUT_TEAM_DATA,
  ...HELD_MESSAGES_TEAM_DATA,
  ...IDLE_COMPACTION_TEAM_DATA,
  {
    collection: 'mexerica_bot_sections',
    holds: "Each person's Sessions: the names of the folders that group their Bots on the apps",
    exported: false,
    why: 'A personal layout, not team data',
    eraseTeam: (teamId) => sections().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => sections().deleteMany({ userId }),
  },
  {
    collection: 'mexerica_session_recents',
    holds: "Each person's recently opened sessions in a team (ids and timestamps only)",
    exported: false,
    why: 'Personal navigation history, not team data',
    eraseTeam: (teamId) => recents().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => recents().deleteMany({ userId }),
  },
]
