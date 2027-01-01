// A Linear organization in memory for tests, with fictitious data only. It shows each token only
// the teams that token may see.
import { randomUUID } from 'node:crypto'

import { answerOf } from './project-issues.answers.fixture'

import type { LinearFetch } from '../linear/api'

export type FakeIssue = {
  id: string
  teamId: string
  projectId: string | null
  title: string
  parentId?: string | null
  order?: number
  state?: string
  stateType?: string
  stateId?: string
  assigneeId?: string
}
export type FakeReaction = { id: string; emoji: string; userId: string }
export type FakeComment = {
  id: string
  body: string
  issueId: string
  userId: string
  parentId?: string
  reactions: FakeReaction[]
}
export type Person = { org: string; teams: string[]; viewerId: string }

function fakeData() {
  const org = randomUUID()
  const [red, blue, launch] = [randomUUID(), randomUUID(), randomUUID()] as const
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
  ] as const

  return {
    org,
    red,
    blue,
    launch,
    issues: [...issues] as [FakeIssue, FakeIssue, FakeIssue, ...FakeIssue[]],
    comments: new Map<string, FakeComment>(),
    /** URLs attached to issues, as "issueId url". */
    attachments: new Set<string>(),
    /** The teams' git automation rules. */
    automations: [] as object[],
    /** The teams Linear names for the project, whoever asks. */
    launchTeams: [red],
    /** Private Linear teams. */
    closed: new Set<string>(),
    /** Tokens Linear refuses. */
    refused: new Set<string>(),
    faults: {
      ignoreFilter: false,
      dropAnswerOnce: false,
      refuseParent: null as object | null,
      /** The next attachment is made, and Linear answers that it already exists. */
      attachExists: false,
      /** Linear answers every change without an error, and does not make it. */
      notMade: false,
      /** What Linear answers to everything, in a shape the app does not expect. */
      strange: null as string | null,
      /** Linear answers 503 to everything. */
      down: false,
      /** Linear answers 403 to everything. */
      forbidden: false,
    },
  }
}

export type FakeData = ReturnType<typeof fakeData>

export function fakeWorkspace() {
  const data = fakeData()
  const people = new Map<string, Person>()
  const calls: { operation: string; token: string; variables: Record<string, unknown> }[] = []
  const addPerson = (token: string, teams: string[], organization = data.org) => {
    people.set(token, { org: organization, teams, viewerId: `user-${token}` })
  }
  const respond = (url: string, init: RequestInit) => {
    const token = (new Headers(init.headers).get('authorization') ?? '').replace(/^Bearer /u, '')
    const { query, variables } = JSON.parse(init.body as string) as {
      query: string
      variables: Record<string, unknown>
    }
    const operation = /(?:query|mutation) (\w+)/u.exec(query)?.[1] ?? ''
    const person = people.get(token)

    calls.push({ operation, token, variables })
    if (data.faults.down) return new Response('{}', { status: 503 })
    if (data.faults.forbidden) return new Response('{}', { status: 403 })
    if (!person || data.refused.has(token)) return new Response('{}', { status: 401 })
    if (data.faults.strange !== null) return new Response(data.faults.strange)
    if (data.faults.notMade && query.trimStart().startsWith('mutation')) {
      const field = /\{\s*(\w+)/u.exec(query.slice(query.indexOf(')')))?.[1] ?? ''

      return Response.json({ data: { [field]: { success: false } } })
    }
    const body = answerOf(data, person, operation, variables)

    if (data.faults.dropAnswerOnce && query.trimStart().startsWith('mutation')) {
      data.faults.dropAnswerOnce = false
      throw new Error(`connection lost to ${url}`)
    }

    return Response.json(body)
  }
  const fetch: LinearFetch = (url, init) => Promise.resolve().then(() => respond(url, init))

  return { ...data, calls, addPerson, fetch }
}
