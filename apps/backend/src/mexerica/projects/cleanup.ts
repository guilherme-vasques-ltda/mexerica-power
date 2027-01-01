// What leaves with a project or with someone's sight of it: its notes, its place in the area, the
// folder states of each computer (MEP-1314) and its Linear link.
import { removeProjectIssueLink } from '../project-issues/store'
import { removeProjectSync } from '../project-issues/sync-store'
import { removeProjectAnswers } from '../saved-answers/store'

import { removeProjectAgentData } from './agents/store'
import { retireVisits } from './agents/visit'
import { keepAreaOfViewers, removeProjectArea } from './area'
import { releaseProjectBot, renameProjectBot } from './bot'
import { mongoProjectDeletions } from './deletion'
import { keepFoldersOfViewers, removeProjectFolders } from './folders'
import { removeProjectNotes } from './notes'
import { removeProjectTalk } from './talk/store'
import { keepVaultOfViewers, removeProjectVault } from './vault/store'
import { markWikiDueQuietly } from './wiki/mark'
import { removeProjectWiki } from './wiki/store'

import type { ProjectDoc } from './schema'
import type { ProjectDeps } from './service'

async function keepProjectDataOfViewers(project: ProjectDoc) {
  await keepAreaOfViewers(project)
  await keepFoldersOfViewers(project)
  // Other Agents answer only in a project that is its person's alone (MEP-2961).
  if (project.visibility !== 'private') await retireVisits(project.teamId, project._id)
  await keepVaultOfViewers(project)
}

async function removeProjectData(teamId: string, projectId: string) {
  await removeProjectNotes(teamId, projectId)
  await removeProjectAnswers(teamId, projectId)
  await removeProjectWiki(teamId, projectId)
  await removeProjectArea(teamId, projectId)
  await removeProjectFolders(teamId, projectId)
  await removeProjectVault(teamId, projectId)
  await removeProjectIssueLink(teamId, projectId)
  await removeProjectSync(teamId, projectId)
  await retireVisits(teamId, projectId)
  await removeProjectAgentData(teamId, projectId)
  await removeProjectTalk(teamId, projectId)
}

/** What follows a project when it changes or goes: its data and its own Bot (MEP-1974). */
export const projectDataDeps = {
  keepAreaOfViewers: keepProjectDataOfViewers,
  removeNotes: removeProjectData,
  renameBot: renameProjectBot,
  releaseBot: releaseProjectBot,
  deletions: mongoProjectDeletions,
  wikiDue: (teamId: string, projectId: string) => markWikiDueQuietly(teamId, projectId, 'project'),
} satisfies Partial<ProjectDeps>
