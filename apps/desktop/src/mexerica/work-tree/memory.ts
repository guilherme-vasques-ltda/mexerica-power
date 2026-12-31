import type { SubAgentsFilter } from '../../lib/chatSummaryPanel.ts'

export type WorkTreeScope = { userId: string; teamId: string; workId: string }

export type WorkTreeView = {
  collapsed: ReadonlySet<string>
  /** Opened by the person, where branches start folded. */
  expanded?: ReadonlySet<string>
  /** Absent until a pill is chosen in this work. */
  filter?: SubAgentsFilter
  /** Rows drawn past the first ones. */
  extra: number
  scrollTop: number
}

export const initialView: WorkTreeView = { collapsed: new Set(), extra: 0, scrollTop: 0 }

// In memory only, and for one account and team at a time.
const views = new Map<string, WorkTreeView>()
let account = ''
let team = ''

export function enterWorkTreeTeam(teamId: string, userId = account) {
  if (teamId !== team || userId !== account) views.clear()
  team = teamId
  account = userId
}

export function readWorkTreeView(scope: WorkTreeScope | undefined): WorkTreeView {
  if (!scope) return initialView
  enterWorkTreeTeam(scope.teamId, scope.userId)

  return views.get(scope.workId) ?? initialView
}

export function writeWorkTreeView(scope: WorkTreeScope | undefined, view: WorkTreeView) {
  if (!scope) return
  enterWorkTreeTeam(scope.teamId, scope.userId)
  views.set(scope.workId, view)
}
