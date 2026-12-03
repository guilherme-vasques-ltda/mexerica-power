import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'
import { addDays, dayKey, sameDay } from '../../views/triggers/calendar/model'

import type { CalendarOccurrence } from './calendarData'

export const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' })
const weekFormat = new Intl.DateTimeFormat(locale, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
})
const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' })

export function CalendarWeek({
  day,
  week,
  now,
  events,
  selectDay,
  goToday,
}: {
  day: Date
  week: Date
  now: Date
  events?: Map<string, CalendarOccurrence[]>
  selectDay: (date: Date) => void
  goToday: () => void
}) {
  return (
    <section
      aria-label={t('Week')}
      className="min-w-0 rounded-xl border border-line-control bg-surface-raised p-2 sm:p-3"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <h2 aria-live="polite" className="text-sm font-semibold text-primary">
          {weekFormat.formatRange(week, addDays(week, 6))}
        </h2>
        <div className="flex items-center gap-1">
          <IconButton
            label={t('Previous week')}
            icon={<ChevronLeft aria-hidden />}
            onClick={() => selectDay(addDays(day, -7))}
          />
          <Button variant="ghost" size="sm" onClick={goToday}>
            {t('Today')}
          </Button>
          <IconButton
            label={t('Next week')}
            icon={<ChevronRight aria-hidden />}
            onClick={() => selectDay(addDays(day, 7))}
          />
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: 7 }, (_, index) => {
          const date = addDays(week, index)
          const key = dayKey(date)
          const count = events?.get(key)?.length
          const selected = sameDay(date, day)

          return (
            <BaseButton
              key={key}
              aria-label={
                count
                  ? `${dayFormat.format(date)} · ${t('Occurrences: {count}', { count })}`
                  : dayFormat.format(date)
              }
              aria-current={sameDay(date, now) ? 'date' : undefined}
              aria-pressed={selected}
              onClick={() => selectDay(date)}
              className={clsx(
                'flex min-w-0 flex-col items-center gap-1 rounded-lg py-2 text-center outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
                selected && 'bg-state-hover ring-1 ring-inset ring-line-focus',
              )}
            >
              <span className="max-w-full truncate text-[11px] text-secondary">
                {weekdayFormat.format(date)}
              </span>
              <span
                className={clsx(
                  'text-base font-semibold text-primary',
                  sameDay(date, now) && 'underline underline-offset-4',
                )}
              >
                {date.getDate()}
              </span>
              <span className="text-[11px] tabular-nums text-secondary" aria-hidden>
                {count ?? '–'}
              </span>
            </BaseButton>
          )
        })}
      </div>
    </section>
  )
}
