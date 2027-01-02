// What each list offers: an issue's own values, the filters and how the list is shown.
import { t } from '../../i18n'

import { cycleName, PRIORITIES, priorityName } from './copy'
import { Dot, PersonMark, PriorityMark, StateMark } from './marks'
import { boardStates, stateFill } from './model'

import type { Property } from './context'
import type { Chip, ChipField, GroupBy, View } from './model'
import type { Choice } from './Picker'
import type {
  Issue,
  IssueMeta,
  Named,
  TeamMeta,
} from '../../../shared/mexerica/project-issues/model'

export type Values = {
  stateId?: string
  priority: number
  assigneeId: string | null
  labelIds: string[]
  cycleId: string | null
  projectId: string | null
}

export const valuesOf = (issue: Issue): Values => ({
  stateId: issue.state.id,
  priority: issue.priority,
  assigneeId: issue.assignee?.id ?? null,
  labelIds: issue.labels.map((label) => label.id),
  cycleId: issue.cycle?.id ?? null,
  projectId: issue.project?.id ?? null,
})

export const propertyName = (property: Property) =>
  ({
    state: t('Status'),
    priority: t('Priority'),
    assignee: t('Assignee'),
    labels: t('Labels'),
    cycle: t('Cycle'),
    project: t('Linear project'),
  })[property]

export const chipFieldName = (field: ChipField) =>
  propertyName(field === 'label' ? 'labels' : field)

const stateIcon = (team: TeamMeta, state: TeamMeta['states'][number]) => (
  <StateMark type={state.type} color={state.color} fill={stateFill(state, team)} />
)

/** `none` is the value of an empty field. */
export function propertyChoices(
  property: Property,
  values: Values,
  team: TeamMeta,
  projects: Named[],
): Choice[] {
  const one = (value: string, label: string, current: string | null | undefined) => ({
    value,
    label,
    selected: (current ?? 'none') === value,
  })

  if (property === 'state')
    return boardStates(team.states).map((state) => ({
      ...one(state.id, state.name, values.stateId),
      icon: stateIcon(team, state),
    }))
  if (property === 'priority')
    return PRIORITIES.map((priority) => ({
      ...one(String(priority), priorityName(priority), String(values.priority)),
      icon: <PriorityMark priority={priority} />,
    }))
  if (property === 'assignee')
    return [
      { ...one('none', t('No assignee'), values.assigneeId), icon: <PersonMark person={null} /> },
      ...team.members.map((person) => ({
        ...one(person.id, person.name, values.assigneeId),
        icon: <PersonMark person={person} />,
      })),
    ]
  if (property === 'labels')
    return team.labels.map((label) => ({
      value: label.id,
      label: label.name,
      selected: values.labelIds.includes(label.id),
      icon: <Dot color={label.color} />,
    }))
  if (property === 'cycle')
    return [
      one('none', t('No cycle'), values.cycleId),
      ...team.cycles.map((cycle) => one(cycle.id, cycleName(cycle), values.cycleId)),
    ]

  return [
    one('none', t('No project'), values.projectId),
    ...projects.map((project) => one(project.id, project.name, values.projectId)),
  ]
}

/** Linear keeps no list of projects per team here: the ones on the loaded issues are offered. */
export function projectsOn(issues: Issue[]): Named[] {
  return [
    ...new Map(
      issues.flatMap((issue) => (issue.project ? [[issue.project.id, issue.project]] : [])),
    ).values(),
  ]
}

export const FILTERS: ChipField[] = ['state', 'assignee', 'priority', 'label', 'cycle', 'project']

/** The values one filter offers. Teams that share a name share a choice. */
export function filterChoices(field: ChipField, meta: IssueMeta, projects: Named[]): Chip[] {
  const named = (entries: [name: string, value: string][]) => {
    const byName = new Map<string, string[]>()

    for (const [name, value] of entries)
      byName.set(name, [...new Set([...(byName.get(name) ?? []), value])])

    return [...byName].map(([name, values]) => ({ field, name, values }))
  }
  const each = <T,>(pick: (team: TeamMeta) => T[]) => meta.teams.flatMap(pick)

  if (field === 'state')
    return named(each((team) => boardStates(team.states)).map((state) => [state.name, state.id]))
  if (field === 'priority')
    return named(PRIORITIES.map((priority) => [priorityName(priority), String(priority)]))
  if (field === 'label')
    return named(each((team) => team.labels).map((label) => [label.name, label.id]))
  if (field === 'assignee')
    return named([
      [t('No assignee'), 'none'],
      ...each((team) => team.members).map((person): [string, string] => [person.name, person.id]),
    ])
  if (field === 'cycle')
    return named([
      [t('No cycle'), 'none'],
      ...each((team) => team.cycles).map((cycle): [string, string] => [cycleName(cycle), cycle.id]),
    ])

  return named([
    [t('No project'), 'none'],
    ...projects.map((project): [string, string] => [project.name, project.id]),
  ])
}

export function displayChoices(view: View, groupBy: GroupBy, showDone: boolean): Choice[] {
  const pick = (value: string, label: string, selected: boolean) => ({ value, label, selected })
  const groups: [GroupBy, string][] = [
    ['state', t('Status')],
    ['assignee', t('Assignee')],
    ['priority', t('Priority')],
    ['project', t('Linear project')],
  ]

  return [
    pick('view:list', t('List'), view === 'list'),
    pick('view:board', t('Board'), view === 'board'),
    ...groups.map(([key, name]) =>
      pick(`group:${key}`, t('Group by: {name}', { name }), groupBy === key),
    ),
    pick('done', t('Show completed and canceled'), showDone),
  ]
}
