import { locale, t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'
import { priorities, priorityName } from '../personal-tasks/inputs'

import type {
  TodoistConflict,
  TodoistProject,
  TodoistState,
} from '../../../shared/mexerica/todoist'

export const projectName = (project: TodoistProject) =>
  project.inbox ? t('Todoist inbox') : project.name

// Keep the same labels in the grant list and the picker, even when just one namesake is allowed.
export function projectChoices(projects: TodoistProject[], disambiguate = true) {
  const names = new Map(projects.map((row) => [row.id, projectName(row)]))
  const seen = new Set<string>()
  const duplicates = new Set<string>()

  for (const name of names.values()) {
    if (seen.has(name)) duplicates.add(name)
    seen.add(name)
  }

  return projects.map((row) => {
    const name = projectName(row)
    const parent = row.parentId && names.get(row.parentId)
    const label = disambiguate && duplicates.has(name) ? `${name} · ${row.id}` : name

    return { value: row.id, label: parent ? `${parent} / ${label}` : label }
  })
}

export const listName = (lists: TodoistState['sync']['lists'], id: string) =>
  lists.find((list) => list.id === id)?.name ?? t('Inbox|personalTasks')

/** One version as the person reads it: a priority's name, a date in their language, or the text. */
export function versionText({ field }: Pick<TodoistConflict, 'field'>, value: string): string {
  if (value === '') return t('Empty')
  if (field === 'priority') {
    const priority = priorities.find((each) => each === value)

    return priority ? priorityName(priority) : value
  }
  if (field !== 'due') return value
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/u.test(value)
  const at = new Date(dayOnly ? `${value}T12:00:00Z` : value)

  if (Number.isNaN(at.getTime())) return value

  return dayOnly
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(at)
    : clockLabel(at, { dateStyle: 'medium', timeStyle: 'short' })
}
