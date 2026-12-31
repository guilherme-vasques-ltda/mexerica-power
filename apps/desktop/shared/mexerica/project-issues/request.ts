// The project issue operations: shared by the renderer and main, which routes them.
import type { IssueChanges, IssueDraft, IssueScope, IssueSync, ListFilter } from './model.ts'

type At = { projectId: string }

export type IssuesOperation = At &
  (
    | { kind: 'projectIssueLink' }
    | {
        kind: 'projectIssueSaveLink'
        accountId: string
        scope: IssueScope
        expectedRevision?: number
      }
    | { kind: 'projectIssueSaveSync'; sync: IssueSync; expectedRevision: number }
    | { kind: 'projectIssueUnlink' }
    | {
        kind: 'projectIssueOptions'
        accountId?: string
        teamsAfter?: string
        projectsAfter?: string
      }
    | { kind: 'projectIssueMeta'; after?: string }
    | { kind: 'projectIssues'; filter?: ListFilter; after?: string }
    | { kind: 'projectIssueChildren'; issueId: string; after?: string }
    | { kind: 'projectIssueCreate'; draft: IssueDraft }
    | { kind: 'projectIssueUpdate'; issueId: string; changes: IssueChanges }
    | { kind: 'projectIssueConsent'; allowed: boolean; generation: string }
    | { kind: 'projectIssueTasks' }
    | { kind: 'projectIssueChoose'; sessionId: string; issueId: string | null }
    | { kind: 'projectIssueRetry'; sessionId: string }
  )

export const isIssuesOperation = (
  op: { kind?: unknown } | null | undefined,
): op is IssuesOperation => typeof op?.kind === 'string' && op.kind.startsWith('projectIssue')

const SEGMENT = /^[\w.:-]{1,128}$/u
const UUID = /^[a-f0-9-]{36}$/iu

function checked(value: unknown, shape: RegExp): string {
  if (typeof value !== 'string' || !shape.test(value)) throw new Error('Invalid issue request')

  return value
}

const uuid = (value: unknown) => checked(value, UUID)

function query(values: Record<string, string | string[] | number[] | undefined>) {
  const search = new URLSearchParams()

  for (const [name, value] of Object.entries(values)) {
    const text = Array.isArray(value) ? value.join(',') : value

    if (text) search.set(name, text)
  }
  const text = search.toString()

  return text ? `?${text}` : ''
}

/** The authenticated route for an operation; the renderer's value is checked. */
export function issuesRequest(
  teamId: string,
  op: IssuesOperation,
): { method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; path: string; body?: unknown } {
  const team = encodeURIComponent(checked(teamId, SEGMENT))
  const base = `/teams/${team}/mexerica-projects/${uuid(op.projectId)}/issues`
  const task = (sessionId: string) => `${base}/tasks/${encodeURIComponent(sessionId)}`

  switch (op.kind) {
    case 'projectIssueLink':
      return { method: 'GET', path: `${base}/link` }
    case 'projectIssueSaveLink': {
      const { accountId, scope, expectedRevision } = op

      return {
        method: 'PUT',
        path: `${base}/link`,
        body: { accountId, scope, ...(expectedRevision ? { expectedRevision } : {}) },
      }
    }
    case 'projectIssueSaveSync':
      return {
        method: 'PATCH',
        path: `${base}/link`,
        body: { sync: op.sync, expectedRevision: op.expectedRevision },
      }
    case 'projectIssueUnlink':
      return { method: 'DELETE', path: `${base}/link` }
    case 'projectIssueOptions': {
      const { accountId, teamsAfter, projectsAfter } = op

      return {
        method: 'GET',
        path: `${base}/options${query({ accountId, teamsAfter, projectsAfter })}`,
      }
    }
    case 'projectIssueMeta':
      return { method: 'GET', path: `${base}/meta${query({ after: op.after })}` }
    case 'projectIssues':
      return { method: 'GET', path: `${base}${query({ ...op.filter, after: op.after })}` }
    case 'projectIssueChildren':
      return {
        method: 'GET',
        path: `${base}/${uuid(op.issueId)}/children${query({ after: op.after })}`,
      }
    case 'projectIssueCreate':
      return { method: 'POST', path: base, body: op.draft }
    case 'projectIssueUpdate':
      return { method: 'PATCH', path: `${base}/${uuid(op.issueId)}`, body: op.changes }
    case 'projectIssueConsent':
      return {
        method: 'PUT',
        path: `${base}/consent`,
        body: { allowed: op.allowed, generation: op.generation },
      }
    case 'projectIssueTasks':
      return { method: 'GET', path: `${base}/tasks` }
    case 'projectIssueChoose':
      return {
        method: 'PUT',
        path: task(checked(op.sessionId, SEGMENT)),
        body: { issueId: op.issueId },
      }
    case 'projectIssueRetry':
      return { method: 'POST', path: `${task(checked(op.sessionId, SEGMENT))}/retry` }
  }
}
