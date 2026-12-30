import { locale } from '../../i18n'

import type {
  DecisionCondition,
  DecisionOperation,
} from '../../../shared/mexerica/project-decisions'

export function replaceOperation(
  list: DecisionOperation[],
  key: string,
  value?: DecisionOperation,
) {
  return [
    ...list.filter((item) => (item.action === 'set' ? item.condition.key : item.key) !== key),
    ...(value ? [value] : []),
  ]
}

export function conditionText(field: DecisionCondition) {
  if (field.kind === 'text') return field.value
  if (field.value.kind === 'date') {
    const date = new Date(`${field.value.date}T00:00:00Z`)

    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
  }

  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: field.value.timeZone,
  }).format(new Date(field.value.instant))
}
