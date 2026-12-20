import { oneOf, record } from './json-shape.ts'

import type { LinearAccountView, LinearStatus } from './linear.ts'

export const LINEAR_TASK_REQUEST_MAX = 3800
const MOVE_RESULTS = ['off', 'updated', 'unchanged', 'unavailable', 'uncertain'] as const

export type LinearTaskPreviewInput = { bindingId: string; identifier: string; accountId: string }
export type LinearTaskConfirmInput = {
  draft: string
  accountId: string
  projectId: string
  botId: string
  request: string
  moveIssue: boolean
  locale?: string
}
export type LinearTaskOption = { id: string; name: string }
type ExistingTask = { kind: 'existing'; sessionId: string }
export type LinearTaskPreview =
  | ExistingTask
  | {
      kind: 'draft'
      draft: string
      identifier: string
      audience: 'only-you'
      moveIssue: true
      projects: LinearTaskOption[]
      bots: LinearTaskOption[]
    }
export type LinearTaskConfirmation =
  ExistingTask | { kind: 'started'; sessionId: string; linear: (typeof MOVE_RESULTS)[number] }

export const supportsLinearTask = (status: LinearStatus | null | undefined) =>
  status?.enabled === true && status.capabilities.linkedTask === 1

export function linearTaskAccounts(status: LinearStatus | null | undefined): LinearAccountView[] {
  if (!status || !supportsLinearTask(status)) return []

  return status.accounts.filter(
    (account) => account.source !== 'workspace' && account.status === 'active',
  )
}

const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 100 && /^[A-Za-z0-9]+-\d+$/u.test(value)
const sessionId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 128
const options = (value: unknown, limit: number): LinearTaskOption[] | null => {
  if (!Array.isArray(value) || value.length > limit) return null
  const parsed = value.map((item: unknown) => {
    const option = record(item)

    return option && sessionId(option.id) && typeof option.name === 'string'
      ? { id: option.id, name: option.name }
      : null
  })

  return parsed.every((option) => option !== null) ? parsed : null
}

export function parseLinearTaskPreview(value: unknown): LinearTaskPreview | null {
  const row = record(value)

  if (!row) return null
  if (row.kind === 'existing' && sessionId(row.sessionId))
    return { kind: 'existing', sessionId: row.sessionId }
  if (
    row.kind !== 'draft' ||
    typeof row.draft !== 'string' ||
    row.draft.length === 0 ||
    row.draft.length > 2048 ||
    !identifier(row.identifier) ||
    row.audience !== 'only-you' ||
    row.moveIssue !== true
  )
    return null
  const projects = options(row.projects, 500)
  const bots = options(row.bots, 200)

  return projects && bots
    ? {
        kind: 'draft',
        draft: row.draft,
        identifier: row.identifier,
        audience: 'only-you',
        moveIssue: true,
        projects,
        bots,
      }
    : null
}

export function parseLinearTaskConfirmation(value: unknown): LinearTaskConfirmation | null {
  const row = record(value)

  if (!row || !sessionId(row.sessionId)) return null
  if (row.kind === 'existing') return { kind: 'existing', sessionId: row.sessionId }
  if (row.kind === 'started' && oneOf(row.linear, MOVE_RESULTS))
    return { kind: 'started', sessionId: row.sessionId, linear: row.linear }

  return null
}

export function validLinearTaskRequest(request: string) {
  return request.trim().length > 0 && request.length <= LINEAR_TASK_REQUEST_MAX
}

export function singleLinearTaskRequest() {
  let inFlight = false

  return <T>(run: () => Promise<T>): Promise<T | null> => {
    if (inFlight) return Promise.resolve(null)
    inFlight = true

    return Promise.resolve()
      .then(run)
      .finally(() => {
        inFlight = false
      })
  }
}
