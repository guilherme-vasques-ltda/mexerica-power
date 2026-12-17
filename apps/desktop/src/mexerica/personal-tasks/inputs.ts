import { t } from '../../i18n'

import type { Priority } from './contract'

export const priorities: Priority[] = ['none', 'low', 'normal', 'high']
export function priorityName(priority: Priority) {
  switch (priority) {
    case 'none':
      return t('No priority')
    case 'low':
      return t('Low')
    case 'normal':
      return t('Normal')
    case 'high':
      return t('High')
  }
}

export function fieldText(data: FormData, field: string) {
  const value = data.get(field)

  return typeof value === 'string' ? value.trim() : ''
}
