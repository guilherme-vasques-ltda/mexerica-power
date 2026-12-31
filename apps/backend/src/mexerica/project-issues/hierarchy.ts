// Sub-issues: one level at a time, in their manual order, and moving an issue under another.
import { AppError } from '@/lib/errors'

import { CHILD_KEYS_QUERY, PARENT_CHAIN_LEVELS, PARENT_CHAIN_QUERY } from './hierarchy-queries'
import { openLinked } from './open'
import { ISSUES_QUERY } from './queries'
import { scopedIssue } from './read'
import { childrenFilter, inScope, issueFilter } from './scope'
import { issueNotFound } from './session'
import { issueView } from './shape'

import type { LinkPlace } from './link'
import type { LinearSession } from './session'
import type { Page, RawIssue } from './shape'
import type { IssueScope } from './store'
import type { LinearFetch } from '../linear/api'
import type { Owner } from '../linear/connections'

type Key = { id: string; subIssueSortOrder: number | null }

/** Parent chains read before a move is refused as unproven. */
const CHAIN_READS = 10

const orderOf = (key: Key) => key.subIssueSortOrder ?? Number.MAX_VALUE
const compare = (a: Key, b: Key) => orderOf(a) - orderOf(b) || a.id.localeCompare(b.id)

const cursorOf = (key: Key) => Buffer.from(`${orderOf(key)}|${key.id}`).toString('base64url')

function after(cursor: string): Key {
  const [order, id] = Buffer.from(cursor, 'base64url').toString().split('|')

  if (!id || !Number.isFinite(Number(order)))
    throw new AppError(400, 'invalid_request', 'Unknown page')

  return { id, subIssueSortOrder: Number(order) }
}

async function childKeys(session: LinearSession, scope: IssueScope, id: string) {
  const keys: Key[] = []
  let cursor: string | null = null

  do {
    const data: { issue: { children: Page<Key> } | null } = await session.read(CHILD_KEYS_QUERY, {
      id,
      children: childrenFilter(session, scope),
      after: cursor,
    })

    if (!data.issue) throw issueNotFound()
    keys.push(...data.issue.children.nodes)
    cursor = data.issue.children.pageInfo.hasNextPage
      ? data.issue.children.pageInfo.endCursor
      : null
  } while (cursor)

  return keys.sort(compare)
}

export async function listChildren(
  owner: Owner,
  place: LinkPlace,
  id: string,
  input: { after?: string; limit: number },
  fetch?: LinearFetch,
) {
  return openLinked(owner, place, fetch, async (session, scope) => {
    await scopedIssue(session, scope, id)
    const from = input.after ? after(input.after) : null
    const rest = (await childKeys(session, scope, id)).filter(
      (key) => !from || compare(key, from) > 0,
    )
    const page = rest.slice(0, input.limit)

    if (page.length === 0) return { issues: [], nextCursor: null }
    const data = await session.read<{ issues: Page<RawIssue> }>(ISSUES_QUERY, {
      filter: {
        and: [
          issueFilter(scope, {}, !session.visible(null)),
          { id: { in: page.map((key) => key.id) } },
        ],
      },
      children: childrenFilter(session, scope),
      first: page.length,
      after: null,
    })
    const found = new Map(
      data.issues.nodes
        .filter((issue) => inScope(scope, issue) && session.visible(issue.team))
        .map((issue) => [issue.id, issueView(session, scope, issue)]),
    )

    return {
      issues: page.flatMap((key) => found.get(key.id) ?? []),
      nextCursor: rest.length > page.length ? cursorOf(page.at(-1)!) : null,
    }
  })
}

type Chain = { id: string; parent?: Chain | null }

/** Refuses a parent that is the issue or sits under it, or whose chain cannot be read to its top. */
export async function checkParent(
  session: LinearSession,
  scope: IssueScope,
  parentId: string,
  issueId?: string,
) {
  await scopedIssue(session, scope, parentId)
  if (!issueId) return
  const unfit = () =>
    new AppError(400, 'invalid_request', 'An issue cannot go under itself or its sub-issues')
  let from = parentId

  for (let read = 0; read < CHAIN_READS; read++) {
    const { issue } = await session.read<{ issue: Chain | null }>(PARENT_CHAIN_QUERY, { id: from })
    let node = issue
    let levels = 0

    if (!node) throw issueNotFound()
    while (node) {
      if (node.id === issueId) throw unfit()
      from = node.id
      if (!node.parent) break
      node = node.parent
      levels++
    }
    if (levels < PARENT_CHAIN_LEVELS) return
  }
  throw unfit()
}
