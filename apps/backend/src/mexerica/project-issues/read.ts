// The issues of a linked project, as the person asking sees them in Linear.
import { agentWrites } from './agent-writes'
import { historyView } from './history'
import { openLinked } from './open'
import { ISSUES_QUERY, ISSUE_ACTIVITY_QUERY, ISSUE_DETAIL_QUERY, ISSUE_QUERY } from './queries'
import { childrenFilter, inScope, issueFilter } from './scope'
import { issueNotFound } from './session'
import { issueView, nextCursor, teamView } from './shape'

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
      children: childrenFilter(session, scope),
      first: limit,
      after: after ?? null,
    })

    return {
      issues: data.issues.nodes
        .filter((issue) => inScope(scope, issue) && session.visible(issue.team))
        .map((issue) => issueView(session, scope, issue)),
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
  const { issue } = await session.read<{ issue: T | null }>(query, {
    id,
    children: childrenFilter(session, scope),
    ...variables,
  })

  if (!issue || !inScope(scope, issue) || !session.visible(issue.team)) throw issueNotFound()

  return issue
}

type Ref = ScopedIssue & { team: { visibility?: string } } & Record<string, unknown>
type Above = Ref & { parent?: Above | null }
type Detail = RawIssue & {
  above: Above | null
  children: Nodes<Ref>
  relations: Nodes<{ id: string; type: string; relatedIssue: Ref }>
  inverseRelations: Nodes<{ id: string; type: string; issue: Ref }>
  attachments: Nodes<{ id: string }>
}
type Activity = ScopedIssue & {
  team: { visibility?: string }
  comments: Page<{ id: string }>
  history: Page<RawHistory>
}

export async function readIssue(
  owner: Owner,
  place: LinkPlace,
  id: string,
  cursors: { commentsAfter?: string; historyAfter?: string },
  fetch?: LinearFetch,
) {
  const agent = await agentWrites(place, id)

  return openLinked(owner, place, fetch, async (session, scope) => {
    const { above, children, relations, inverseRelations, attachments, ...issue } =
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

    /** Up from the issue until one that may not be shown; the nearest comes last. */
    const ancestors: Ref[] = []

    for (let node = above; node && visible(node); node = node.parent ?? null) {
      const { parent: _, ...ref } = node

      ancestors.unshift(refView(ref))
    }

    return {
      issue: issueView(session, scope, issue),
      agentCreated: agent.created,
      parent: ancestors.at(-1) ?? null,
      ancestors,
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
      attachments: attachments.nodes.map((each) => ({ ...each, agent: agent.wrote(each.id) })),
      comments: {
        nodes: comments.nodes.map((each) => ({ ...each, agent: agent.wrote(each.id) })),
        nextCursor: nextCursor(comments),
      },
      history: {
        nodes: history.nodes.map((entry) => historyView(session, entry)),
        nextCursor: nextCursor(history),
      },
    }
  })
}
