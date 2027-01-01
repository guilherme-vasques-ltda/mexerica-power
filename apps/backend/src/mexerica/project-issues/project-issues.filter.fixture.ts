// The part of Linear's IssueFilter the project issues send, applied for real.
import type { FakeIssue } from './project-issues.fixture'

type Comparator = {
  null?: boolean
  id?: { eq?: string; in?: string[] }
  visibility?: { eq: string }
  contains?: string
}

export type Filter = {
  and?: Filter[]
  or?: Filter[]
  team?: Comparator
  project?: Comparator
  id?: { in: string[] }
  state?: { type?: { in: string[] } }
  searchableContent?: Comparator
}

type TeamOf = (id: string) => { visibility: string }

function related(value: string | null, rule: Comparator) {
  if (rule.null) return value === null
  if (rule.id?.eq) return value === rule.id.eq

  return value !== null && (rule.id?.in?.includes(value) ?? false)
}

function inTeam(issue: FakeIssue, rule: Comparator, teamOf: TeamOf) {
  if (rule.visibility) return teamOf(issue.teamId).visibility === rule.visibility.eq

  return related(issue.teamId, rule)
}

/** A field this fake does not know matches nothing. */
export function matches(issue: FakeIssue, filter: Filter, teamOf: TeamOf): boolean {
  const { and, or, team, project, searchableContent, id, state, ...unknown } = filter
  const each = (part: Filter) => matches(issue, part, teamOf)

  if (Object.keys(unknown).length > 0) return false
  if (and && !and.every(each)) return false
  if (or && !or.some(each)) return false
  if (id?.in && !id.in.includes(issue.id)) return false
  if (searchableContent && !issue.title.includes(searchableContent.contains ?? '')) return false
  if (state?.type && !state.type.in.includes(issue.stateType ?? 'started')) return false
  if (project && !related(issue.projectId, project)) return false

  return !team || inTeam(issue, team, teamOf)
}
