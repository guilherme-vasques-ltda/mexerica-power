// The Linear link of each project, for the registry: ids only, never issue content.
import { projectIssueLinks } from '../project-issues/store'
import { issueConsents, taskLinks } from '../project-issues/sync-store'

import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

export const PROJECT_ISSUE_LINKS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_project_issue_links',
  holds:
    'Which Linear organization, team or project each project is linked to (ids only), the sync choices and who linked it',
  exported: false,
  why: 'It points at a connection that does not migrate, and at projects that do not yet',
  eraseTeam: (teamId) => projectIssueLinks().deleteMany({ teamId: sameTeam(teamId) }),
  // The link is the project's: it stays, without the name of who made it.
  eraseAccount: (userId) =>
    projectIssueLinks().updateMany({ linkedBy: userId }, { $set: { linkedBy: '' } }),
}

export const PROJECT_ISSUE_CONSENTS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_project_issue_consents',
  holds: 'Whether each person agreed to have their Tasks update the project’s Linear issues',
  exported: false,
  why: 'It is an answer about a link that does not migrate',
  eraseTeam: (teamId) => issueConsents().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => issueConsents().deleteMany({ userId }),
}

export const PROJECT_ISSUE_TASKS_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_project_issue_tasks',
  holds: 'Which Linear issue each Task follows (ids only) and which updates were already sent',
  exported: false,
  why: 'It points at a connection and at issues that do not migrate',
  eraseTeam: (teamId) => taskLinks().deleteMany({ teamId: sameTeam(teamId) }),
  eraseAccount: (userId) => taskLinks().deleteMany({ ownerUserId: userId }),
}
