// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { locale, t } from '../../i18n'

import type { Week, WeekCause } from './contract'

/** The plural form of the language: languages with more than two need their own "few". */
function plural(count: number, one: () => string, few: () => string, many: () => string) {
  const form = new Intl.PluralRules(locale).select(count)

  if (form === 'one') return one()

  return form === 'few' ? few() : many()
}

/** The week's count in words. */
export function weekSentence({ opening, current, entries, exits, since }: Week, zone: string) {
  const count = entries.length
  const done = exits.filter((row) => row.cause === 'complete').length
  const rest = exits.length - done
  const came = plural(
    count,
    () => t('{count} came in|weekOne', { count }),
    () => t('{count} came in|weekFew', { count }),
    () => t('{count} came in|weekMany', { count }),
  )
  const completed = plural(
    done,
    () => t('{count} completed|weekOne', { count: done }),
    () => t('{count} completed|weekFew', { count: done }),
    () => t('{count} completed|weekMany', { count: done }),
  )
  const other = plural(
    rest,
    () => t('{count} left for other reasons|weekOne', { count: rest }),
    () => t('{count} left for other reasons|weekFew', { count: rest }),
    () => t('{count} left for other reasons|weekMany', { count: rest }),
  )

  if (opening === undefined) {
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: zone }).format(
      new Date(since ?? 0),
    )

    return rest
      ? t('Partial history since {date}: {came}, {completed}, {other}', {
          date,
          came,
          completed,
          other,
        })
      : t('Partial history since {date}: {came}, {completed}', { date, came, completed })
  }

  return rest
    ? t('Started with {opening}, {came}, {completed}, {other}, now {current}', {
        opening,
        came,
        completed,
        other,
        current,
      })
    : t('Started with {opening}, {came}, {completed}, now {current}', {
        opening,
        came,
        completed,
        current,
      })
}

export function reasonLabel(cause: WeekCause): string {
  switch (cause) {
    case 'create':
      return t('Created|week')
    case 'edit':
      return t('Date changed|week')
    case 'restore':
      return t('Change undone|week')
    case 'complete':
      return t('Completed|personalTasks')
    case 'reopen':
      return t('Reopened|week')
    case 'archive':
      return t('Archived|personalTasks')
    case 'unarchive':
      return t('Unarchived|week')
    case 'delete':
      return t('Removed|week')
    case 'repeat':
      return t('Next repeat|week')
  }
}
