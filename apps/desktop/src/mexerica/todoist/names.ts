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
