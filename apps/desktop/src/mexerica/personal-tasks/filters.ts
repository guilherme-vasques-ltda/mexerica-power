import { Archive, CalendarRange, CircleCheck, Clock3, ListTodo, Sun } from 'lucide-react'

import { t } from '../../i18n'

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
