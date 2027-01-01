// What projects keep (MEP-500), for the registry.
import { db } from '@/lib/db'

import {
  PROJECT_AGENTS_COLLECTION,
  PROJECT_CITED_COLLECTION,
  projectAgents,
  projectCited,
} from '../projects/agents/store'
import { PROJECT_LIMITS_COLLECTION, projectLimits } from '../projects/held-limit'
import {
  TALK_MESSAGES_COLLECTION,
  TALK_RUNS_COLLECTION,
  talkMessages,
  talkRuns,
} from '../projects/talk/store'
import { eraseVaultChoicesOf, vaultChoices } from '../projects/vault/store'

import { eraseOwnProjectRows } from './project-deliverables-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const noteKeys = () => db().collection('mexerica_project_note_keys')
const groups = () => db().collection('mexerica_project_groups')
const placements = () => db().collection('mexerica_project_placements')
const folders = () => db().collection('mexerica_project_folders')
const deletions = () => db().collection('mexerica_project_deletions')
const projects = () =>
  db().collection<{
    memberIds: string[]
    rules?: unknown
    personalDriveFolder?: unknown
    guidanceChanged?: { userId: string }
    talkJoined?: { userId: string }[]
  }>('mexerica_projects')

/** What a project holds. An eraser of one of these may have failed just before this one runs. */
const HELD = [
  TALK_MESSAGES_COLLECTION,
  TALK_RUNS_COLLECTION,
  'mexerica_project_issue_links',
  'mexerica_notebook_entries',
  'mexerica_deliverable_comments',
  'mexerica_deliverable_corrections',
  'mexerica_deliverable_versions',
  'mexerica_project_deliverables',
  'mexerica_project_wikis',
  'mexerica_project_wiki_versions',
]

export const PROJECTS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_projects',
  holds:
    "The team's projects: names, GitHub repository names and branches, instructions, its maker's rules, the path of its Drive folder, who sees each, who last changed its instructions or rules and who was added to it, with when",
  exported: false,
  why: 'Projects need their own ZIP part first; a team imported elsewhere makes them again',
  eraseTeam: (teamId) => projects().deleteMany({ teamId: sameTeam(teamId) }),
  // A person's own projects go with them; one shared with the team stays, without their name or rules.
  eraseAccount: async (userId) => {
    // First: without its project, nothing says whose these were, and they would stay for good.
    for (const name of HELD) await eraseOwnProjectRows(db().collection(name), userId)
    await projects().deleteMany({ createdBy: userId, visibility: { $ne: 'team' } })
    await projects().updateMany({ memberIds: userId }, { $pull: { memberIds: userId } })
    await projects().updateMany(
      { 'talkJoined.userId': userId },
      { $pull: { talkJoined: { userId } } },
    )
    await projects().updateMany(
      { 'guidanceChanged.userId': userId },
      { $set: { 'guidanceChanged.userId': '' } },
    )
    await projects().updateMany(
      { createdBy: userId },
      { $set: { createdBy: '' }, $unset: { rules: '', personalDriveFolder: '' } },
    )
  },
}

/** Deletions of a project still being finished (MEP-1974). */
export const PROJECT_DELETIONS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_project_deletions',
  holds:
    'Projects whose deletion is not finished yet: the id of the project, who deleted it and when; each leaves with the last step',
  exported: false,
  why: 'Work this server still owes itself, about projects that no longer exist',
  eraseTeam: (teamId) => deletions().deleteMany({ teamId: sameTeam(teamId) }),
  // The rest of the project still has to go: only who asked is forgotten.
  eraseAccount: (userId) => deletions().updateMany({ userId }, { $set: { userId: '' } }),
}

export const PROJECT_NOTE_KEYS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_project_note_keys',
  holds:
    'Which key id seals each person\'s "só eu" project notes now, and the last deletions of a key\'s notes (when, key id, count); never a key or a note',
  exported: false,
  why: "The keys live on the person's devices; another team has none of them",
  eraseTeam: (teamId) => noteKeys().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => noteKeys().deleteMany({ userId }),
}

/** Each person's own groups inside projects, and where they filed each task (MEP-620). */
export const PROJECT_AREA_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_project_groups',
    holds: "The names and order of each person's own groups inside a project",
    exported: false,
    why: 'A personal layout of projects that do not migrate yet',
    eraseTeam: (teamId) => groups().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => groups().deleteMany({ userId }),
  },
  {
    collection: 'mexerica_project_placements',
    holds: "Which of a person's groups each task or Capy conversation of a project sits in",
    exported: false,
    why: 'A personal layout of projects that do not migrate yet',
    eraseTeam: (teamId) => placements().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => placements().deleteMany({ userId }),
  },
]

export const PROJECT_LIMITS_TEAM_DATA: TeamDataEntry = {
  collection: PROJECT_LIMITS_COLLECTION,
  holds: 'Which project limits the repositories of a conversation that is not in it (ids only)',
  exported: false,
  why: 'It names projects, which do not migrate yet',
  eraseTeam: (teamId) => projectLimits().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => projectLimits().deleteMany({ userId }),
}

/** Other Agents in a project's conversation (MEP-2961). */
export const PROJECT_AGENTS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: PROJECT_AGENTS_COLLECTION,
    holds: 'Which of their Agents each person added to a project (ids only)',
    exported: false,
    why: 'It names projects, which do not migrate yet',
    eraseTeam: (teamId) => projectAgents().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => projectAgents().deleteMany({ userId }),
  },
  {
    collection: PROJECT_CITED_COLLECTION,
    holds:
      'Each Agent cited in a project conversation: ids, how its answer stands and the text it was shown of that conversation',
    exported: false,
    why: 'Delivery state of projects, which do not migrate yet',
    eraseTeam: (teamId) => projectCited().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => projectCited().deleteMany({ userId }),
  },
]

/** The one conversation of each shared project (MEP-2716). */
export const PROJECT_TALK_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: TALK_MESSAGES_COLLECTION,
    holds:
      "What was said in each shared project's conversation: the text, who wrote it or whose AI answered, and their name",
    exported: false,
    why: 'It belongs to projects, which do not migrate yet',
    eraseTeam: (teamId) => talkMessages().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => talkMessages().deleteMany({ userId }),
  },
  {
    collection: TALK_RUNS_COLLECTION,
    holds: 'Which Agent each message of a project conversation asked and how it stands (ids only)',
    exported: false,
    why: 'Delivery state of projects, which do not migrate yet',
    eraseTeam: (teamId) => talkRuns().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => talkRuns().deleteMany({ userId }),
  },
]

/** What each person's computers said about a project's folders: never a path (MEP-1314). */
export const PROJECT_FOLDERS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_project_folders',
  holds:
    "Per person, project and computer: the computer's name, an opaque reference and whether each repository's folder is ready; never a path",
  exported: false,
  why: 'A state of computers in this team; the paths stay on each computer',
  eraseTeam: (teamId) => folders().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => folders().deleteMany({ userId }),
}

/** Which of their Vault items each person lets a project use (MEP-2945): ids only. */
export const PROJECT_VAULT_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_project_vault_choices',
  holds:
    'Per person and project: the ids of the Vault items its work may use, and the ids of the people a shared one is for; never a name, a value or a key',
  exported: false,
  why: 'A Vault belongs to its person and is never exported, and projects do not migrate yet',
  eraseTeam: (teamId) => vaultChoices().deleteMany({ teamId }),
  eraseAccount: eraseVaultChoicesOf,
}

/** When the choices above began on this server, so whoever was in a project then goes on as before. */
export const PROJECT_BEGINNINGS_DATA: TeamDataEntry = {
  collection: 'mexerica_project_beginnings',
  holds:
    'One date per server: when the choice of Vault items began, and whether it was all written',
  exported: false,
  why: 'It is about this server, not about a team',
  keptBecause: 'It names no person and no team',
}
