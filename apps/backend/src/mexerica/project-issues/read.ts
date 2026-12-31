// The issues of a linked project, as the person asking sees them in Linear.
import { historyView } from './history'
import { openLinked } from './open'
import { ISSUES_QUERY, ISSUE_ACTIVITY_QUERY, ISSUE_DETAIL_QUERY, ISSUE_QUERY } from './queries'
import { inScope, issueFilter } from './scope'
import { issueNotFound } from './session'
import { issueView, nextCursor, paged, teamView } from './shape'

import type { RawHistory } from './history'
import type { LinkPlace } from './link'
import type { IssueFilters, ScopedIssue } from './scope'
import type { LinearSession } from './session'
import type { Nodes, Page, RawIssue } from './shape'
import type { IssueScope } from './store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

export async function listIssues(
  owner: Owner,
  place: LinkPlace,
  { after, limit, ...filters }: IssueFilters & { after?: string; limit: number },
  fetch?: LinearFetch,
) {
  return openLinked(owner, place, fetch, async (session, scope) => {
    const data = await session.read<{ issues: Page<RawIssue> }>(ISSUES_QUERY, {
      filter: issueFilter(scope, filters, !session.visible(null)),
      first: limit,
      after: after ?? null,
    })

    return {
      issues: data.issues.nodes
        .filter((issue) => inScope(scope, issue) && session.visible(issue.team))
        .map(issueView),
      nextCursor: nextCursor(data.issues),
    }
  })
}

/** The issue when it is inside the link's scope; 404 otherwise, even if Linear shows it. */
export async function scopedIssue<T extends ScopedIssue = RawIssue>(
  session: LinearSession,
  scope: IssueScope,
  id: string,
  query = ISSUE_QUERY,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const { issue } = await session.read<{ issue: T | null }>(query, { id, ...variables })

  if (!issue || !inScope(scope, issue) || !session.visible(issue.team)) throw issueNotFound()

  return issue
}

type Ref = ScopedIssue & { team: { visibility?: string } } & Record<string, unknown>
type Detail = RawIssue & {
  parent: Ref | null
  children: Nodes<Ref>
  relations: Nodes<{ id: string; type: string; relatedIssue: Ref }>
  inverseRelations: Nodes<{ id: string; type: string; issue: Ref }>
  attachments: Nodes<unknown>
}
type Activity = ScopedIssue & {
  team: { visibility?: string }
  comments: Page<unknown>
  history: Page<RawHistory>
}

export async function readIssue(
  owner: Owner,
  place: LinkPlace,
  id: string,
  cursors: { commentsAfter?: string; historyAfter?: string },
  fetch?: LinearFetch,
) {
  return openLinked(owner, place, fetch, async (session, scope) => {
    const { parent, children, relations, inverseRelations, attachments, ...issue } =
      await scopedIssue<Detail>(session, scope, id, ISSUE_DETAIL_QUERY)
    const { comments, history } = await scopedIssue<Activity>(
      session,
      scope,
      id,
      ISSUE_ACTIVITY_QUERY,
      {
        commentsAfter: cursors.commentsAfter ?? null,
        historyAfter: cursors.historyAfter ?? null,
      },
    )
    const visible = (ref: Ref) => inScope(scope, ref) && session.visible(ref.team)
    const refView = (ref: Ref) => ({ ...ref, team: teamView(ref.team) })

    return {
      issue: issueView(issue),
      parent: parent && visible(parent) ? refView(parent) : null,
      children: children.nodes.filter(visible).map(refView),
      relations: [
        ...relations.nodes.map((each) => ({
          id: each.id,
          type: each.type,
          inverse: false,
          issue: each.relatedIssue,
        })),
        ...inverseRelations.nodes.map((each) => ({
          id: each.id,
          type: each.type,
          inverse: true,
          issue: each.issue,
        })),
      ]
        .filter((relation) => visible(relation.issue))
        .map((relation) => ({ ...relation, issue: refView(relation.issue) })),
      attachments: attachments.nodes,
      comments: paged(comments),
      history: {
        nodes: history.nodes.map((entry) => historyView(session, entry)),
        nextCursor: nextCursor(history),
      },
    }
  })
}
