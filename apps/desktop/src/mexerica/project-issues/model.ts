// The list and the board worked out from what the server answered. No React, no texts.
import type {
  Issue,
  IssueMeta,
  IssueState,
  ListFilter,
  StateType,
  TeamMeta,
} from '../../../shared/mexerica/project-issues/model'

export type Tab = 'all' | 'active' | 'backlog' | 'mine'
export type View = 'list' | 'board'
export type GroupBy = 'state' | 'assignee' | 'priority' | 'project'
export type ChipField = 'state' | 'assignee' | 'priority' | 'label' | 'cycle' | 'project'
/** One filter the person added. A name shared by teams stands for all their ids. */
export type Chip = { field: ChipField; name: string; values: string[] }

export type Choices = {
  tab: Tab
  chips: Chip[]
  q: string
  showDone: boolean
}

const OPEN: StateType[] = ['triage', 'backlog', 'unstarted', 'started']
const TAB_TYPES: Partial<Record<Tab, StateType[]>> = {
  active: ['started', 'unstarted'],
  backlog: ['backlog'],
}

/** The server does the filtering, so pages hold only what is shown. */
export function listFilter({ tab, chips, q, showDone }: Choices, viewerId?: string): ListFilter {
  const filter: ListFilter = {}
  const types = TAB_TYPES[tab] ?? (showDone ? undefined : OPEN)

  if (types) filter.stateType = types
  for (const { field, values } of chips) {
    if (field === 'priority') filter.priority = [...(filter.priority ?? []), ...values.map(Number)]
    else filter[field] = [...(filter[field] ?? []), ...values]
  }
  if (tab === 'mine' && viewerId) filter.assignee = [viewerId]
  if (q.trim()) filter.q = q.trim()

  return filter
}

const HEX = /^#[0-9a-f]{3,8}$/iu

/** A colour Linear keeps; anything else falls back to the text around it. */
export const linearColor = (color: string) => (HEX.test(color) ? color : 'currentColor')

export const isDone = (type: StateType) =>
  type === 'completed' || type === 'canceled' || type === 'duplicate'

/** How many of the six segments a started state fills, from its place among its team's. */
export function stateFill(state: IssueState, team: TeamMeta | undefined) {
  if (state.type !== 'started') return 0
  const started = (team?.states ?? [])
    .filter((each) => each.type === 'started')
    .sort((a, b) => a.position - b.position)
  const at = started.findIndex((each) => each.id === state.id)

  return at < 0 ? 3 : Math.min(5, Math.max(1, Math.round(((at + 1) * 6) / (started.length + 1))))
}

const LIST_ORDER: StateType[] = [
  'triage',
  'started',
  'unstarted',
  'backlog',
  'completed',
  'canceled',
  'duplicate',
]
const BOARD_ORDER: StateType[] = [
  'triage',
  'backlog',
  'unstarted',
  'started',
  'completed',
  'canceled',
  'duplicate',
]

/** In the list, what is furthest along among the started states comes first. */
export function listStates(states: IssueState[]) {
  return [...states].sort(
    (a, b) =>
      LIST_ORDER.indexOf(a.type) - LIST_ORDER.indexOf(b.type) ||
      (a.type === 'started' ? b.position - a.position : a.position - b.position),
  )
}

export function boardStates(states: IssueState[]) {
  return [...states].sort(
    (a, b) => BOARD_ORDER.indexOf(a.type) - BOARD_ORDER.indexOf(b.type) || a.position - b.position,
  )
}

export type Group = {
  key: string
  issues: Issue[]
  state?: IssueState
  teamId?: string
  priority?: number
  person?: Issue['assignee']
  project?: Issue['project']
}

/** Urgent first, none last. */
const priorityRank = (priority: number) => priority || 5

export function groupIssues(issues: Issue[], by: GroupBy, meta: IssueMeta | undefined): Group[] {
  const groups = new Map<string, Group>()
  const into = (key: string, fields: Omit<Group, 'key' | 'issues'>, issue?: Issue) => {
    const group = groups.get(key) ?? { key, issues: [], ...fields }

    if (issue) group.issues.push(issue)
    groups.set(key, group)
  }

  for (const issue of issues) {
    if (by === 'state') into(issue.state.id, { state: issue.state, teamId: issue.team.id }, issue)
    else if (by === 'priority') into(`p${issue.priority}`, { priority: issue.priority }, issue)
    else if (by === 'assignee')
      into(issue.assignee?.id ?? 'none', { person: issue.assignee }, issue)
    else into(issue.project?.id ?? 'none', { project: issue.project }, issue)
  }
  const list = [...groups.values()]

  if (by === 'priority')
    return list.sort((a, b) => priorityRank(a.priority!) - priorityRank(b.priority!))
  if (by !== 'state')
    return list.sort((a, b) => Number(a.key === 'none') - Number(b.key === 'none'))
  const order = listStates(
    list.map((group) => ({
      ...group.state!,
      // Position read from the team's own list, which is current after a change there.
      position:
        meta?.teams
          .find((team) => team.id === group.teamId)
          ?.states.find((state) => state.id === group.key)?.position ?? group.state!.position,
    })),
  ).map((state) => state.id)

  return list.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
}

/** One column per state of every team in the link, empty ones included. */
export function boardColumns(issues: Issue[], meta: IssueMeta, showDone: boolean): Group[] {
  return meta.teams.flatMap((team) =>
    boardStates(team.states)
      .filter((state) => showDone || !isDone(state.type))
      .map((state) => ({
        key: state.id,
        state,
        teamId: team.id,
        issues: issues.filter((issue) => issue.state.id === state.id),
      })),
  )
}

/** Sub-issues stay inside their parent when the parent is on screen too. */
export function withoutNested(issues: Issue[]) {
  const shown = new Set(issues.map((issue) => issue.id))

  return issues.filter((issue) => !issue.parentId || !shown.has(issue.parentId))
}
