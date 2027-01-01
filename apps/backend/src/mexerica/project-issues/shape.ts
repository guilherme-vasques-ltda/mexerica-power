// Linear's answers as the app receives them: lists without `nodes`, pages with a next cursor.
import { inScope } from './scope'

import type { IssueScope } from './store'

export type Nodes<T> = { nodes: T[] }
export type Page<T> = Nodes<T> & { pageInfo: { hasNextPage: boolean; endCursor: string | null } }

export const nextCursor = (page: Page<unknown>) =>
  page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null

export const paged = <T>(page: Page<T>) => ({ nodes: page.nodes, nextCursor: nextCursor(page) })

type Team = { id: string; key: string; name: string; visibility?: string }
export type ParentKey = {
  id: string
  team: { id: string; visibility?: string }
  project: { id: string } | null
}

export type RawIssue = {
  id: string
  team: Team
  project: { id: string; name: string } | null
  labels: Nodes<{ id: string; name: string; color: string }>
  parent: ParentKey | null
  subIssues: Page<{ state: { type: string } }>
} & Record<string, unknown>

export const teamView = <T extends { visibility?: string }>({ visibility: _, ...team }: T) => team

const DONE = new Set(['completed', 'canceled', 'duplicate'])

/** Never a partial total: past the page the app only learns there are more. */
function tally({ nodes, pageInfo }: RawIssue['subIssues']) {
  if (pageInfo.hasNextPage) return { done: null, total: null, more: true }

  return {
    done: nodes.filter((child) => DONE.has(child.state.type)).length,
    total: nodes.length,
    more: false,
  }
}

export function issueView(
  session: { visible: (team: { visibility?: string }) => boolean },
  scope: IssueScope,
  { labels, team, parent, subIssues, ...issue }: RawIssue,
) {
  const shown = parent !== null && inScope(scope, parent) && session.visible(parent.team)

  return {
    ...issue,
    team: teamView(team),
    labels: labels.nodes,
    parentId: shown ? parent.id : null,
    subIssues: tally(subIssues),
  }
}
