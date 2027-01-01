// The part of Linear a link reaches. Every read and write is held inside it here, on the server.
import type { IssueScope } from './store'

export type ScopedIssue = {
  team: { id: string; visibility?: string }
  project: { id: string } | null
}

export function inScope(scope: IssueScope, issue: ScopedIssue): boolean {
  if (scope.kind === 'team') return issue.team.id === scope.id
  if (scope.kind === 'project') return issue.project?.id === scope.id

  return true
}

export type IssueFilters = {
  state?: string[]
  stateType?: string[]
  assignee?: string[]
  label?: string[]
  priority?: number[]
  cycle?: string[]
  project?: string[]
  q?: string
}

const byId = (ids: string[]) => ({ id: { in: ids } })

/** An id or `none`, for a field that may be empty. */
function optionalRelation(field: string, values: string[]) {
  const ids = values.filter((value) => value !== 'none')
  const options = [
    ...(ids.length ? [{ [field]: byId(ids) }] : []),
    ...(values.includes('none') ? [{ [field]: { null: true } }] : []),
  ]

  const [only, ...more] = options

  return only && more.length === 0 ? only : { or: options }
}

/** Linear's IssueFilter: the scope and every filter joined by `and`, so none can widen it. */
export function issueFilter(scope: IssueScope, filters: IssueFilters, publicOnly: boolean) {
  const parts: Record<string, unknown>[] = []

  if (scope.kind !== 'all') parts.push({ [scope.kind]: { id: { eq: scope.id } } })
  if (publicOnly) parts.push({ team: { visibility: { eq: 'public' } } })
  if (filters.state) parts.push({ state: byId(filters.state) })
  if (filters.stateType) parts.push({ state: { type: { in: filters.stateType } } })
  if (filters.assignee) parts.push(optionalRelation('assignee', filters.assignee))
  if (filters.label) parts.push({ labels: { some: byId(filters.label) } })
  if (filters.priority) parts.push({ priority: { in: filters.priority } })
  if (filters.cycle) parts.push(optionalRelation('cycle', filters.cycle))
  if (filters.project) parts.push(optionalRelation('project', filters.project))
  if (filters.q) parts.push({ searchableContent: { contains: filters.q } })

  return parts.length ? { and: parts } : {}
}

/** The filter for the sub-issues connection of Linear: only sub-issues inside the link that may be shown. */
export const childrenFilter = (session: { visible: (team: null) => boolean }, scope: IssueScope) =>
  issueFilter(scope, {}, !session.visible(null))
