// A Linear organization in memory for tests, with fictitious data only. It applies the filters it
// is sent and shows each token only the teams that token may see.
import { randomUUID } from 'node:crypto'

import type { LinearFetch } from '../linear/api'

export type FakeIssue = {
  id: string
  teamId: string
  projectId: string | null
  title: string
}

type Person = { org: string; teams: string[] }

export function fakeWorkspace() {
  const org = randomUUID()
  const [red, blue] = [randomUUID(), randomUUID()]
  const launch = randomUUID()
  const issue = (teamId: string, projectId: string | null, title: string): FakeIssue => ({
    id: randomUUID(),
    teamId,
    projectId,
    title,
  })
  const issues = [
    issue(red, launch, 'red launch'),
    issue(red, null, 'red only'),
    issue(blue, null, 'blue secret'),
  ]
  const comments = new Map<string, { id: string; body: string; issueId: string }>()
  const people = new Map<string, Person>()
  const calls: { operation: string; token: string; variables: Record<string, any> }[] = []
  const faults = { ignoreFilter: false, dropAnswerOnce: false }
  const closed = new Set<string>()
  const refused = new Set<string>()

  const addPerson = (token: string, teams: string[], organization = org) => {
    people.set(token, { org: organization, teams })
  }

  const state = { id: randomUUID(), name: 'Doing', type: 'started', color: '#f80', position: 2 }
  const teamView = (id: string) => ({
    id,
    key: id === red ? 'RED' : 'BLU',
    name: id === red ? 'Red team' : 'Blue team',
    visibility: closed.has(id) ? 'private' : 'public',
  })
  const planned = () => ({
    teams: {
      nodes: issues
        .filter((each) => each.projectId === launch)
        .map((each) => ({ visibility: teamView(each.teamId).visibility })),
    },
  })
  const view = (each: FakeIssue) => ({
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
    state,
    assignee: null,
    labels: { nodes: [] },
    cycle: null,
    project: each.projectId ? { id: each.projectId, name: 'Launch' } : null,
    team: teamView(each.teamId),
  })

  const matches = (each: FakeIssue, filter: any): boolean =>
    Object.entries(filter ?? {}).every(([field, rule]: [string, any]) => {
      if (field === 'and') return rule.every((part: unknown) => matches(each, part))
      if (field === 'or') return rule.some((part: unknown) => matches(each, part))
      if (field === 'searchableContent') return each.title.includes(rule.contains)
      if (field !== 'team' && field !== 'project') return false
      const value = field === 'team' ? each.teamId : each.projectId

      if (rule.visibility) return teamView(each.teamId).visibility === rule.visibility.eq

      if (rule.null) return value === null
      if (rule.id.eq) return value === rule.id.eq

      return rule.id.in.includes(value)
    })

  const page = <T>(nodes: T[]) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } })
  const missing = () => ({ errors: [{ message: 'Entity not found' }] })

  function answer(operation: string, variables: any, person: Person) {
    const organization = { id: person.org, name: 'Sample org' }
    const ok = (data: object) => ({ data: { organization, ...data } })
    const sees = (teamId: string) => person.org === org && person.teams.includes(teamId)
    const mine = issues.filter((each) => sees(each.teamId))
    const find = (id: string) => mine.find((each) => each.id === id)
    const projects = mine.some((each) => each.projectId === launch)
      ? [{ id: launch, name: 'Launch', ...planned() }]
      : []

    switch (operation) {
      case 'ProjectIssuesOrganization':
        return ok({})
      case 'ProjectIssuesTeamName':
        return sees(variables.id) ? ok({ team: teamView(variables.id) }) : missing()
      case 'ProjectIssuesProjectName':
        return projects[0]?.id === variables.id ? ok({ project: projects[0] }) : missing()
      case 'ProjectIssuesOptions':
        return ok({ teams: page(person.teams.map(teamView)), projects: page(projects) })
      case 'ProjectIssuesList':
        return ok({
          issues: page(
            mine
              .filter((each) => faults.ignoreFilter || matches(each, variables.filter))
              .slice(0, variables.first)
              .map(view),
          ),
        })
      case 'ProjectIssuesOne': {
        const found = find(variables.id)

        return found ? ok({ issue: view(found) }) : missing()
      }
      case 'ProjectIssuesDetail': {
        const found = find(variables.id)
        const others = mine.filter((each) => each.id !== variables.id)

        return found
          ? ok({
              issue: {
                ...view(found),
                description: 'body',
                parent: null,
                children: { nodes: others.map(view) },
                relations: { nodes: [] },
                inverseRelations: { nodes: [] },
                attachments: { nodes: [] },
              },
            })
          : missing()
      }
      case 'ProjectIssuesActivity': {
        const found = find(variables.id)

        return found
          ? ok({
              issue: {
                team: teamView(found.teamId),
                project: found.projectId ? { id: found.projectId } : null,
                comments: page([]),
                history: page([]),
              },
            })
          : missing()
      }
      case 'ProjectIssuesTeams':
        return ok({ teams: page(person.teams.map(teamView)) })
      case 'ProjectIssuesProjectTeams':
        return projects[0] ? ok({ project: { teams: { nodes: [teamView(red)] } } }) : missing()
      case 'ProjectIssuesWorkspaceLabels':
        return ok({ issueLabels: { nodes: [{ id: 'l1', name: 'Bug', color: '#f00' }] } })
      case 'ProjectIssuesTeamMeta':
        return ok({
          team: {
            ...teamView(variables.id),
            states: { nodes: [state] },
            labels: { nodes: [] },
            members: { nodes: [] },
            cycles: { nodes: [] },
          },
        })
      case 'ProjectIssuesCreate': {
        const { input } = variables

        if (issues.some((each) => each.id === input.id))
          return { errors: [{ message: 'conflict on insert' }] }
        const made = {
          id: input.id,
          teamId: input.teamId,
          projectId: input.projectId ?? null,
          title: input.title,
        }

        issues.push(made)

        return { data: { issueCreate: { success: true, issue: view(made) } } }
      }
      case 'ProjectIssuesUpdate': {
        const found = find(variables.id)!

        Object.assign(found, { title: variables.input.title ?? found.title })

        return { data: { issueUpdate: { success: true, issue: view(found) } } }
      }
      case 'ProjectIssuesCommentCreate': {
        const { input } = variables

        if (comments.has(input.id)) return { errors: [{ message: 'conflict on insert' }] }
        comments.set(input.id, input)

        return { data: { commentCreate: { success: true, comment: { ...input } } } }
      }
      case 'ProjectIssuesComment': {
        const found = comments.get(variables.id)

        return found ? { data: { comment: { ...found, issue: { id: found.issueId } } } } : missing()
      }
      default:
        return missing()
    }
  }

  const fetch: LinearFetch = async (_url, init) => {
    const token = (new Headers(init.headers).get('authorization') ?? '').replace(/^Bearer /u, '')
    const { query, variables } = JSON.parse(init.body as string) as {
      query: string
      variables: Record<string, any>
    }
    const operation = /(?:query|mutation) (\w+)/u.exec(query)?.[1] ?? ''
    const person = people.get(token)

    calls.push({ operation, token, variables })
    if (!person || refused.has(token)) return new Response('{}', { status: 401 })
    const body = answer(operation, variables, person)

    if (faults.dropAnswerOnce && query.trimStart().startsWith('mutation')) {
      faults.dropAnswerOnce = false
      throw new Error('connection lost')
    }

    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  return {
    org,
    red,
    blue,
    launch,
    issues,
    comments,
    calls,
    faults,
    closed,
    refused,
    addPerson,
    fetch,
  }
}
