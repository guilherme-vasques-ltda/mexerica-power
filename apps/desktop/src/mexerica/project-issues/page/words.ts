// The sentences of the activity.
import { locale, t } from '../../../i18n'
import { dayText, priorityName } from '../copy'

import type { Change, Field } from './timeline'

export function changeText(change: Change): string {
  switch (change.field) {
    case 'created':
      return t('created the issue')
    case 'title':
      return t('changed the title')
    case 'description':
      return t('changed the description')
    case 'estimate':
      return t('changed the estimate')
    case 'status':
      return change.from
        ? t('moved it from {from} to {to}', { from: change.from, to: change.to })
        : t('moved it to {to}', { to: change.to })
    case 'assignee':
      return change.to ? t('assigned it to {name}', { name: change.to }) : t('removed the assignee')
    case 'priority':
      return t('set the priority to {name}', { name: priorityName(change.to) })
    case 'due':
      return change.to
        ? t('set the due date to {date}', { date: dayText(change.to) })
        : t('removed the due date')
    case 'cycle':
      return change.to
        ? t('moved it to the cycle {name}', { name: change.to })
        : t('removed it from the cycle')
    case 'project':
      return change.to
        ? t('moved it to the project {name}', { name: change.to })
        : t('removed it from the project')
    case 'labels':
      return [
        change.added.length
          ? t('added the labels {names}', { names: change.added.join(', ') })
          : '',
        change.removed.length
          ? t('removed the labels {names}', { names: change.removed.join(', ') })
          : '',
      ]
        .filter(Boolean)
        .join(' · ')
  }
}

const fieldName = (field: Field | 'created') =>
  ({
    created: '',
    title: t('the title'),
    description: t('the description'),
    status: t('the status'),
    assignee: t('the assignee'),
    priority: t('the priority'),
    due: t('the due date'),
    estimate: t('the estimate'),
    cycle: t('the cycle'),
    project: t('the project'),
    labels: t('the labels'),
  })[field]

/** One line for several changes: what was touched, without the values. */
export function groupText(changes: Change[]) {
  const names = [...new Set(changes.map((change) => fieldName(change.field)).filter(Boolean))]
  const list = new Intl.ListFormat(locale).format(names)

  return changes.some((change) => change.field === 'created')
    ? t('created the issue and adjusted {list}', { list })
    : t('changed {list}', { list })
}

const moment = new Intl.DateTimeFormat(locale, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

export const when = (at: string) => moment.format(new Date(at))
