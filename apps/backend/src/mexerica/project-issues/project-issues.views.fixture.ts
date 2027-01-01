// The fake Linear as one person's token sees it.
import { matches } from './project-issues.filter.fixture'

import type { Filter } from './project-issues.filter.fixture'
import type { FakeComment, FakeData, FakeIssue, Person } from './project-issues.fixture'

export type Variables = Record<string, unknown> & {
  id: string
  first: number
  filter: Filter
  children?: Filter
  input: {
    id: string
    teamId: string
    projectId?: string
    issueId: string
    title?: string
    body: string
    parentId?: string | null
    subIssueSortOrder?: number
    emoji: string
    commentId: string
    stateId?: string
    assigneeId?: string
  }
}

const STATE = { id: 'state', name: 'Doing', type: 'started', color: '#f80', position: 2 }

export const page = <T>(nodes: T[], more = false) => ({
  nodes,
  pageInfo: { hasNextPage: more, endCursor: null },
})
export const missing = () => ({ errors: [{ message: 'Entity not found' }] })
export const conflict = () => ({ errors: [{ message: 'conflict on insert' }] })

const user = (id: string) => ({ id, name: 'Person', avatarUrl: null })

export function viewOf(data: FakeData, person: Person, variables: Variables) {
  const team = (id: string) => ({
    id,
    key: id === data.red ? 'RED' : 'BLU',
    name: id === data.red ? 'Red team' : 'Blue team',
    visibility: data.closed.has(id) ? 'private' : 'public',
  })
  const sees = (teamId: string) => person.org === data.org && person.teams.includes(teamId)
  const mine = () => data.issues.filter((each) => sees(each.teamId))
  const find = (id: string | null | undefined) => mine().find((each) => each.id === id)
  const projects = () => {
    const teams = data.issues.filter((each) => each.projectId === data.launch)
    const nodes = teams.map((each) => ({ visibility: team(each.teamId).visibility }))

    return mine().some((each) => each.projectId === data.launch)
      ? [{ id: data.launch, name: 'Launch', teams: { nodes } }]
      : []
  }
  const childrenOf = (id: string) =>
    mine().filter((each) => each.parentId === id && matches(each, variables.children ?? {}, team))
  const ref = (each: FakeIssue) => ({
    id: each.id,
    identifier: `X-${each.id.slice(0, 4)}`,
    title: each.title,
    url: `https://linear.app/sample/issue/${each.id}`,
    state: { ...STATE, type: each.state ?? STATE.type },
    team: team(each.teamId),
    project: each.projectId ? { id: each.projectId, name: 'Launch' } : null,
  })
  const issue = (each: FakeIssue, counted = 40) => {
    const parent = find(each.parentId)
    const children = childrenOf(each.id)

    return {
      ...ref(each),
      priority: 0,
      estimate: null,
      dueDate: null,
      sortOrder: 1,
      subIssueSortOrder: each.order ?? null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      assignee: null,
      labels: { nodes: [] },
      cycle: null,
      parent: parent ? ref(parent) : null,
      subIssues: page(
        children.slice(0, counted).map((child) => ({ state: ref(child).state })),
        children.length > counted,
      ),
    }
  }
  /** The parents of an issue, nested as the query asks for them. */
  const above = (each: FakeIssue, levels: number): object | null => {
    const parent = find(each.parentId)

    return parent && levels > 0 ? { ...ref(parent), parent: above(parent, levels - 1) } : null
  }
  const comment = ({ userId, parentId, reactions, issueId, ...rest }: FakeComment) => ({
    ...rest,
    parent: parentId ? { id: parentId } : null,
    user: userId ? user(userId) : null,
    reactions: reactions.map((each) => ({
      id: each.id,
      emoji: each.emoji,
      user: user(each.userId),
    })),
    issue: { id: issueId },
  })
  const viewer = user(person.viewerId)

  return {
    data,
    person,
    team,
    sees,
    mine,
    find,
    projects,
    childrenOf,
    ref,
    issue,
    above,
    comment,
    viewer,
  }
}

export type View = ReturnType<typeof viewOf>
export type Answer = (view: View, variables: Variables) => object

export const ok = (view: View, body: object) => ({
  data: { organization: { id: view.person.org, name: 'Sample org' }, ...body },
})

/** An answer about one issue the token sees. */
export const about = (view: View, id: string, body: (found: FakeIssue) => object) => {
  const found = view.find(id)

  return found ? ok(view, { issue: body(found) }) : missing()
}
