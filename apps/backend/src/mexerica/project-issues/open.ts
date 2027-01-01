// Opens a project's link with the account of whoever is asking.
import { AppError } from '@/lib/errors'

import { issueNotFound, withSession } from './session'
import { findIssueLink } from './store'
import { viewerAccount } from './viewer'

import type { LinkPlace } from './link'
import type { LinearSession } from './session'
import type { IssueScope } from './store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

const ownAccountRequired = () =>
  new AppError(
    403,
    'linear_own_account_required',
    'Connect your own Linear account to make changes',
  )

/** A change needs one of the person's own accounts: the team workspace only reads. */
export async function openLinked<T>(
  owner: Owner,
  place: LinkPlace,
  fetch: LinearFetch | undefined,
  work: (session: LinearSession, scope: IssueScope) => Promise<T>,
  { write = false }: { write?: boolean } = {},
): Promise<T> {
  const link = await findIssueLink(place.teamId, place.projectId)

  if (!link) throw new AppError(404, 'not_found', 'This project is not linked to Linear')
  const account = await viewerAccount(owner, link.orgId)

  if (write && (!account || account.source === 'workspace')) throw ownAccountRequired()
  if (!account) throw issueNotFound()

  return withSession(account, link.orgId, fetch, (session) => work(session, link.scope))
}
