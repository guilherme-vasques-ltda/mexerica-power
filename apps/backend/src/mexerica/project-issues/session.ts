// GraphQL calls made with one account. The team workspace serves only public Linear teams, and
// everything Linear does not show answers the same 404.
import { AppError } from '@/lib/errors'

import { withLinearAccount } from '../linear/access'
import { LinearApiError, linearQuery } from '../linear/api'

import type { LinearAccessAccount } from '../linear/access'
import type { LinearFetch } from '../linear/api'

/** Linear said no to a change: its own reason, when it gives one for people, travels with it. */
const refusalOf = (error: LinearApiError) =>
  error.refusal === null || error.alreadyExists || error.planLimit
    ? error
    : new AppError(422, 'linear_refused', error.refusal || 'Linear refused this change')

export const issueNotFound = () => new AppError(404, 'linear_not_found', 'Linear issue not found')

export type TeamSeen = { visibility?: string } | null | undefined
export type ProjectSeen = { teams?: { nodes: TeamSeen[] } } | null | undefined

export type LinearSession = {
  visible: (team: TeamSeen) => boolean
  visibleProject: (project: ProjectSeen) => boolean
  /** A query that selects `organization { id }`. */
  read: <T>(query: string, variables?: Record<string, unknown>) => Promise<T>
  /** A mutation or follow-up, only after a read of the same session. */
  send: <T>(query: string, variables: Record<string, unknown>) => Promise<T>
}

/** `orgId` null accepts whichever organization the account is in, and reports it from reads. */
export function withSession<T>(
  account: LinearAccessAccount,
  orgId: string | null,
  fetch: LinearFetch | undefined,
  work: (session: LinearSession) => Promise<T>,
): Promise<T> {
  return withLinearAccount(account, (token) => {
    const auth = { token, kind: account.source === 'key' ? 'key' : 'oauth' } as const
    const visible = (team: TeamSeen) =>
      account.source !== 'workspace' || team?.visibility === 'public'
    const visibleProject = (project: ProjectSeen) =>
      account.source !== 'workspace' || (project?.teams?.nodes.some(visible) ?? false)
    const send = async <R>(query: string, variables: Record<string, unknown> = {}) => {
      try {
        return await linearQuery<R>(auth, query, variables, { fetch })
      } catch (error) {
        if (error instanceof LinearApiError && (error.notFound || error.status === 403))
          throw issueNotFound()
        if (error instanceof LinearApiError && query.trimStart().startsWith('mutation'))
          throw refusalOf(error)
        throw error
      }
    }
    const read = async <R>(query: string, variables: Record<string, unknown> = {}) => {
      const data = await send<R & { organization?: { id?: string } | null }>(query, variables)

      if (!data.organization?.id || (orgId !== null && data.organization.id !== orgId))
        throw issueNotFound()

      return data as R
    }

    return work({ visible, visibleProject, read, send })
  })
}
