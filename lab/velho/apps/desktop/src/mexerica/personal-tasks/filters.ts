import { Archive, CalendarRange, CircleCheck, Clock3, ListTodo, Sun } from 'lucide-react'

import { locale, t } from '../../i18n'

import type { Item } from './contract'

/** Search affects the visible rows only. Progress and sidebar totals use all tasks. */
export function matchingTasks(items: readonly Item[], search: string) {
  const term = search.trim().toLocaleLowerCase(locale)

  return term
    ? items.filter((item) =>
        [item.title, item.notes].some((value) => value?.toLocaleLowerCase(locale).includes(term)),
      )
    : items
}

export const filters = () => [
  { key: 'today', label: t('Today'), icon: Sun },
  { key: 'upcoming', label: t('Upcoming days'), icon: CalendarRange },
  { key: 'all', label: t('All|personalTasks'), icon: ListTodo },
  { key: 'undated', label: t('No date'), icon: Clock3 },
]
export const history = () => [
  { key: 'completed', label: t('Completed|personalTasks'), icon: CircleCheck },
  { key: 'archived', label: t('Archived|personalTasks'), icon: Archive },
]
