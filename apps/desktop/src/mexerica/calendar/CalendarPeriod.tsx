import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'
import { dayKey, formatEventTime, sameDay } from '../../views/triggers/calendar/model'

import { dayFormat } from './calendarData'

import type { CalendarOccurrence } from './calendarData'
import type { ScheduleViewMode } from '../../views/triggers/calendar/model'

const weekFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' })
const modes = [
  { value: 'month', label: t('Month') },
  { value: 'week', label: t('Week') },
  { value: 'day', label: t('Day') },
] as const

export function CalendarPeriod({
  mode,
  onMode,
  days,
  day,
  now,
  events,
  openDay,
  openOccurrence,
  step,
  goToday,
}: {
  mode: ScheduleViewMode
  onMode: (mode: ScheduleViewMode) => void
  days: Date[]
  day: Date
  now: Date
  events?: Map<string, CalendarOccurrence[]>
  openDay: (date: Date) => void
  openOccurrence: (key: string) => void
  step: (direction: -1 | 1) => void
  goToday: () => void
}) {
  const moveFocus = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    if (mode === 'day' && moveFocus.current) {
      moveFocus.current = false
      heading.current?.focus()
    }
  }, [mode])

  function showDay(date: Date) {
    moveFocus.current = true
    openDay(date)
  }

  const title = {
    month: () => monthFormat.format(day),
    week: () => weekFormat.formatRange(days[0], days[6]),
    day: () => dayFormat.format(day),
  }[mode]()

  return (
    <section className="@container min-w-0 rounded-xl border border-line-control bg-surface-raised p-2 sm:p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <h2
          ref={heading}
          tabIndex={-1}
          aria-live="polite"
          className="text-sm font-semibold text-primary first-letter:uppercase"
        >
          {title}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <IconButton
              label={mode === 'week' ? t('Previous week') : t('Previous')}
              icon={<ChevronLeft aria-hidden />}
              onClick={() => step(-1)}
            />
            <Button variant="ghost" size="sm" onClick={goToday}>
              {t('Today')}
            </Button>
            <IconButton
              label={mode === 'week' ? t('Next week') : t('Next')}
              icon={<ChevronRight aria-hidden />}
              onClick={() => step(1)}
            />
          </div>
          <div
            role="group"
            aria-label={t('View')}
            className="flex items-center gap-0.5 rounded-lg bg-surface-sunken p-0.5"
          >
            {modes.map(({ value, label }) => (
              <Button
                key={value}
                variant={mode === value ? 'secondary' : 'ghost'}
                size="xs"
                aria-pressed={mode === value}
                onClick={() => onMode(value)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      </div>
      {mode !== 'day' && (
        <div className="grid grid-cols-7 gap-1">
          {mode === 'month' &&
            days.slice(0, 7).map((date) => (
              <span
                key={dayKey(date)}
                aria-hidden
                className="py-1 text-center text-[11px] text-secondary"
              >
                {weekdayFormat.format(date)}
              </span>
            ))}
          {days.map((date) => {
            const key = dayKey(date)
            const rows = events?.get(key) ?? []
            const count = rows.length
            const today = sameDay(date, now)
            const month = mode === 'month'
            const otherMonth = month && date.getMonth() !== day.getMonth()

            return (
              <div
                key={key}
                className={clsx(
                  'min-w-0',
                  month &&
                    'min-h-[4.25rem] rounded-md border border-line-control bg-surface-sheet @lg:min-h-[6.25rem]',
                  otherMonth && 'bg-surface-sunken',
                )}
              >
                <BaseButton
                  aria-label={
                    count
                      ? `${dayFormat.format(date)} · ${t('Occurrences: {count}', { count })}`
                      : dayFormat.format(date)
                  }
                  aria-current={today ? 'date' : undefined}
                  onClick={() => showDay(date)}
                  className={clsx(
                    'flex w-full min-w-0 flex-col items-center rounded-md text-center outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
                    month ? 'py-1 font-medium' : 'gap-1 py-2',
                    today && 'bg-state-hover underline underline-offset-4',
                  )}
                >
                  {!month && (
                    <span className="max-w-full truncate text-[11px] text-secondary">
                      {weekdayFormat.format(date)}
                    </span>
                  )}
                  <span
                    className={clsx(
                      'font-semibold',
                      month ? 'text-xs' : 'text-base',
                      otherMonth ? 'text-secondary' : 'text-primary',
                    )}
                  >
                    {date.getDate()}
                  </span>
                  {!month && (
                    <span className="text-[11px] tabular-nums text-secondary" aria-hidden>
                      {count || '–'}
                    </span>
                  )}
                </BaseButton>
                {month && count > 0 && (
                  <MonthOccurrences
                    rows={rows}
                    date={date}
                    openDay={showDay}
                    openOccurrence={openOccurrence}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function MonthOccurrences({
  rows,
  date,
  openDay,
  openOccurrence,
}: {
  rows: CalendarOccurrence[]
  date: Date
  openDay: (date: Date) => void
  openOccurrence: (key: string) => void
}) {
  return (
    <div className="space-y-0.5 px-0.5 pb-0.5 @lg:px-1">
      {rows.slice(0, 2).map((row) => {
        const label = `${dayFormat.format(date)} · ${formatEventTime(row.start)} · ${row.trigger.name}`

        return (
          <BaseButton
            key={row.key}
            title={label}
            aria-label={label}
            onClick={() => openOccurrence(row.key)}
            className={clsx(
              'block w-full truncate rounded bg-state-hover px-0.5 text-left text-[11px] leading-5 outline-none hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-line-focus @lg:px-1',
              row.status === 'started' && 'bg-status-success/10 text-status-success',
              row.status === 'missed' && 'bg-status-warning/10 text-status-warning',
              row.status !== 'started' && row.status !== 'missed' && 'text-primary',
              row.status === 'paused' && 'border border-dashed border-line-control',
            )}
          >
            <time
              dateTime={row.start.toISOString()}
              className="mr-1 hidden text-secondary @lg:inline"
            >
              {formatEventTime(row.start)}
            </time>
            {row.trigger.name}
          </BaseButton>
        )
      })}
      {rows.length > 2 && (
        <BaseButton
          aria-label={`${t('Show more')} · ${dayFormat.format(date)} · ${t('Occurrences: {count}', { count: rows.length - 2 })}`}
          title={`${dayFormat.format(date)} · ${t('Occurrences: {count}', { count: rows.length })}`}
          onClick={() => openDay(date)}
          className="block w-full truncate rounded px-0.5 text-center text-[11px] leading-5 text-secondary outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus @lg:px-1 @lg:text-left"
        >
          +{rows.length - 2}
        </BaseButton>
      )}
    </div>
  )
}
