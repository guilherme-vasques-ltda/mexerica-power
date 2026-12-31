// What the fake Linear answers to each operation of the project issues.
import { matches } from './project-issues.filter.fixture'

import type { Filter } from './project-issues.filter.fixture'
import type { FakeData, FakeIssue, Person } from './project-issues.fixture'

type Variables = Record<string, unknown> & {
  id: string
  first: number
  filter: Filter
  input: {
    id: string
    teamId: string
    projectId?: string
    issueId: string
    title: string
    body: string
  }
}

const STATE = { id: 'state', name: 'Doing', type: 'started', color: '#f80', position: 2 }

const page = <T>(nodes: T[]) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } })
const missing = () => ({ errors: [{ message: 'Entity not found' }] })
const conflict = () => ({ errors: [{ message: 'conflict on insert' }] })

/** The fake as one person's token sees it. */
function viewOf(data: FakeData, person: Person) {
  const team = (id: string) => ({
    id,
    key: id === data.red ? 'RED' : 'BLU',
    name: id === data.red ? 'Red team' : 'Blue team',
    visibility: data.closed.has(id) ? 'private' : 'public',
  })
  const sees = (teamId: string) => person.org === data.org && person.teams.includes(teamId)
  const mine = () => data.issues.filter((each) => sees(each.teamId))
  const projects = () => {
    const teams = data.issues.filter((each) => each.projectId === data.launch)
    const nodes = teams.map((each) => ({ visibility: team(each.teamId).visibility }))

    return mine().some((each) => each.projectId === data.launch)
      ? [{ id: data.launch, name: 'Launch', teams: { nodes } }]
      : []
  }
  const issue = (each: FakeIssue) => ({
    id: each.id,
    identifier: `X-${each.id.slice(0, 4)}`,
    title: each.title,
    url: `https://linear.app/sample/issue/${each.id}`,
    priority: 0,
    estimate: null,
    dueDate: null,
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    state: STATE,
    assignee: null,
    labels: { nodes: [] },
    cycle: null,
    project: each.projectId ? { id: each.projectId, name: 'Launch' } : null,
    team: team(each.teamId),
  })
  const find = (id: string) => mine().find((each) => each.id === id)

  return { data, person, team, sees, mine, projects, issue, find }
}

type View = ReturnType<typeof viewOf>
type Answer = (view: View, variables: Variables) => object

const ok = (view: View, body: object) => ({
  data: { organization: { id: view.person.org, name: 'Sample org' }, ...body },
})

/** An answer about one issue the token sees. */
const about = (view: View, id: string, body: (found: FakeIssue) => object) => {
  const found = view.find(id)

  return found ? ok(view, { issue: body(found) }) : missing()
}

const READS: Record<string, Answer> = {
  ProjectIssuesOrganization: (view) => ok(view, {}),
  ProjectIssuesTeamName: (view, { id }) =>
    view.sees(id) ? ok(view, { team: view.team(id) }) : missing(),
  ProjectIssuesProjectName: (view, { id }) => {
    const project = view.projects().find((each) => each.id === id)

    return project ? ok(view, { project }) : missing()
  },
  ProjectIssuesOptions: (view) =>
    ok(view, {
      teams: page(view.person.teams.map((id) => view.team(id))),
      projects: page(view.projects()),
    }),
  ProjectIssuesList: (view, { filter, first }) => {
    const found = view
      .mine()
      .filter((each) => view.data.faults.ignoreFilter || matches(each, filter, view.team))

    return ok(view, { issues: page(found.slice(0, first).map((each) => view.issue(each))) })
  },
  ProjectIssuesOne: (view, { id }) => about(view, id, (found) => view.issue(found)),
  ProjectIssuesDetail: (view, { id }) =>
    about(view, id, (found) => ({
      ...view.issue(found),
      description: 'body',
      parent: null,
      children: {
        nodes: view
          .mine()
          .filter((each) => each.id !== id)
          .map((each) => view.issue(each)),
      },
      relations: { nodes: [] },
      inverseRelations: { nodes: [] },
      attachments: { nodes: [] },
    })),
  ProjectIssuesActivity: (view, { id }) =>
    about(view, id, (found) => ({
      team: view.team(found.teamId),
      project: found.projectId ? { id: found.projectId } : null,
      comments: page([]),
      history: page([]),
    })),
  ProjectIssuesTeams: (view) => ok(view, { teams: page(view.person.teams.map(view.team)) }),
  ProjectIssuesProjectTeams: (view) =>
    view.projects().length
      ? ok(view, { project: { teams: { nodes: [view.team(view.data.red)] } } })
      : missing(),
  ProjectIssuesWorkspaceLabels: (view) =>
    ok(view, { issueLabels: { nodes: [{ id: 'l1', name: 'Bug', color: '#f00' }] } }),
  ProjectIssuesTeamMeta: (view, { id }) =>
    ok(view, {
      team: {
        ...view.team(id),
        states: { nodes: [STATE] },
        labels: { nodes: [] },
        members: { nodes: [] },
        cycles: { nodes: [] },
      },
    }),
}

const WRITES: Record<string, Answer> = {
  ProjectIssuesCreate: (view, { input }) => {
    if (view.data.issues.some((each) => each.id === input.id)) return conflict()
    const { id, teamId, title, projectId = null } = input
    const made = { id, teamId, projectId, title }

    view.data.issues.push(made)

    return { data: { issueCreate: { success: true, issue: view.issue(made) } } }
  },
  ProjectIssuesUpdate: (view, { id, input }) => {
    const found = view.find(id)

    if (!found) return missing()
    found.title = input.title || found.title

    return { data: { issueUpdate: { success: true, issue: view.issue(found) } } }
  },
  ProjectIssuesCommentCreate: (view, { input }) => {
    if (view.data.comments.has(input.id)) return conflict()
    view.data.comments.set(input.id, input)

    return { data: { commentCreate: { success: true, comment: { ...input } } } }
  },
  ProjectIssuesComment: (view, { id }) => {
    const found = view.data.comments.get(id)

    return found ? { data: { comment: { ...found, issue: { id: found.issueId } } } } : missing()
  },
}

export function answerOf(
  data: FakeData,
  person: Person,
  operation: string,
  variables: Record<string, unknown>,
): object {
  const answer = READS[operation] ?? WRITES[operation]

  return answer ? answer(viewOf(data, person), variables as Variables) : missing()
}
