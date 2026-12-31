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
  searchableContent?: Comparator
}

type TeamOf = (id: string) => { visibility: string }

function related(value: string | null, rule: Comparator) {
  if (rule.null) return value === null
  if (rule.id?.eq) return value === rule.id.eq

  return value !== null && (rule.id?.in?.includes(value) ?? false)
}

/** A field this fake does not know matches nothing. */
export function matches(issue: FakeIssue, filter: Filter, teamOf: TeamOf): boolean {
  const { and, or, team, project, searchableContent, ...unknown } = filter
  const each = (part: Filter) => matches(issue, part, teamOf)

  if (Object.keys(unknown).length > 0) return false
  if (and && !and.every(each)) return false
  if (or && !or.some(each)) return false
  if (searchableContent && !issue.title.includes(searchableContent.contains ?? '')) return false
  if (project && !related(issue.projectId, project)) return false
  if (team?.visibility) return teamOf(issue.teamId).visibility === team.visibility.eq

  return !team || related(issue.teamId, team)
}
