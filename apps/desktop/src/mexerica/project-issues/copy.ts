// Words for values the server sends.
import { locale, t } from '../../i18n'

import type { Cycle, IssueTask } from '../../../shared/mexerica/project-issues/model'

export const PRIORITIES = [0, 1, 2, 3, 4]

export function priorityName(priority: number) {
  return (
    [
      t('No priority'),
      t('Urgent|priority'),
      t('High|priority'),
      t('Medium|priority'),
      t('Low|priority'),
    ][priority] ?? ''
  )
}

const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** A date as Linear keeps it, year-month-day, without moving it to another day. */
export const dayText = (date: string) => day.format(new Date(`${date.slice(0, 10)}T00:00:00Z`))

/** Past its date, as this computer counts days. */
export function isOverdue(date: string, now = new Date()) {
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')

  return date < today
}

export function cycleName(cycle: Cycle) {
  const name = cycle.name || t('Cycle {number}', { number: cycle.number })

  return cycle.endsAt ? t('{name} · until {date}', { name, date: dayText(cycle.endsAt) }) : name
}

export function taskWord(status: IssueTask['status'], running: boolean) {
  if (running) return t('Running')
  const words = {
    open: t('Open|state'),
    waiting: t('Waiting'),
    ready: t('Ready for review|task'),
    blocked: t('Blocked|task'),
    failed: t('Failed'),
    done: t('Done'),
  }

  return words[status]
}
