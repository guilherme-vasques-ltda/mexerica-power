// Which part of Linear a project is linked to. Only ids: names, titles and issue content are read
// live with the account of whoever looks, so a member without Linear access learns nothing.
import { db } from '@/lib/db'

export type IssueScope = { kind: 'team' | 'project'; id: string } | { kind: 'all' }
export type IssueSync = { enabled: boolean; createIssue: boolean }

export type ProjectIssueLink = {
  teamId: string
  projectId: string
  provider: 'linear'
  orgId: string
  scope: IssueScope
  sync: IssueSync
  /** Creation was last switched on then: no Task older than that gets a new issue. */
  createSince?: Date
  linkedBy: string
  revision: number
  /** Replaced when the organization or scope changes; never repeats, also after a new link. */
  generation: string
  createdAt: Date
  updatedAt: Date
}

export const projectIssueLinks = () =>
  db().collection<ProjectIssueLink>('mexerica_project_issue_links')

let indexes: Promise<unknown> | undefined

export function prepareIssueLinks() {
  indexes ??= projectIssueLinks()
    .createIndex({ teamId: 1, projectId: 1 }, { unique: true })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export const findIssueLink = (teamId: string, projectId: string) =>
  projectIssueLinks().findOne({ teamId, projectId })

export async function removeProjectIssueLink(teamId: string, projectId: string) {
  await projectIssueLinks().deleteOne({ teamId, projectId })
}
