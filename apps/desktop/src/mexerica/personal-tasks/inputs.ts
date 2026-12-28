import { t } from '../../i18n/index.ts'

import type { Area, Priority, RepeatInput, TaskType } from './contract'

export const priorities: Priority[] = ['none', 'low', 'normal', 'high']
export function priorityName(priority: Priority) {
  switch (priority) {
    case 'none':
      return t('No priority')
    case 'low':
      return t('Low|taskPriority')
    case 'normal':
      return t('Normal|taskPriority')
    case 'high':
      return t('High|taskPriority')
  }
}

export function typeName(value: TaskType) {
  return value === 'appointment' ? t('Appointment') : t('Task|personalTasks')
}

export function areaName(value: Area | '') {
  if (value === 'personal') return t('Personal')
  if (value === 'work') return t('Work')

  return t('Not set')
}

export function repeatName(value: RepeatInput['every'] | '') {
  switch (value) {
    case 'day':
      return t('Every day')
    case 'week':
      return t('Every week')
    case 'month':
      return t('Every month')
    case '':
      return t('Does not repeat')
  }
}

export function fieldText(data: FormData, field: string) {
  const value = data.get(field)

  return typeof value === 'string' ? value.trim() : ''
}
