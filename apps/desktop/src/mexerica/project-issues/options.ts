import { issuesCall } from './client'

import type { LinkOptions } from '../../../shared/mexerica/project-issues/model'
import type { Where } from './queries'

/** The person's accounts and, for one of them, a page of what it sees. */
export const readOptions = (
  at: Where,
  accountId?: string,
  after?: { teamsAfter?: string; projectsAfter?: string },
) =>
  issuesCall<LinkOptions>(at.teamId, {
    kind: 'projectIssueOptions',
    projectId: at.projectId,
    accountId,
    ...after,
  })
