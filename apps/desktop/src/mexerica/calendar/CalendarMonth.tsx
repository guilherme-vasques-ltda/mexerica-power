import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'

import { locale, t } from '../../i18n'
import {
  dayKey,
  eventDotClasses,
  formatEventTime,
  sameDay,
} from '../../views/triggers/calendar/model'

import { dayFormat, dayLabel, isRecord, occurrenceLabel } from './calendarData'
import { StatusMark } from './StatusMark'

import type { CalendarOccurrence } from './calendarData'

const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' })

type Props = {
  days: Date[]
  day: Date
  now: Date
  events: Map<string, CalendarOccurrence[]>
  botName: (row: CalendarOccurrence) => string | undefined
  openDay: (date: Date) => void
  openOccurrence: (key: string) => void
  empty?: string
}

export function CalendarMonth({ days, events, empty, ...cell }: Props) {
  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div aria-hidden className="grid grid-cols-7 border-b border-line-control">
        {days.slice(0, 7).map((date) => (
          <span
            key={dayKey(date)}
            className="truncate px-1 py-2 text-center text-[11px] text-secondary first-letter:uppercase @2xl:px-2 @2xl:text-left"
          >
            {weekdayFormat.format(date)}
          </span>
        ))}
      </div>
      <div className="grid flex-1 auto-rows-[minmax(3.75rem,1fr)] grid-cols-7 @2xl:auto-rows-[minmax(6.75rem,1fr)]">
        {days.map((date, index) => (
          <MonthCell
            key={dayKey(date)}
            {...cell}
            date={date}
            rows={events.get(dayKey(date)) ?? []}
            lastColumn={index % 7 === 6}
          />
        ))}
      </div>
      {empty && (
        <p
          role="status"
          className="absolute left-1/2 top-24 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-line-control bg-surface-raised px-4 py-3 text-sm text-secondary shadow-sm"
        >
          {empty}
        </p>
      )}
    </div>
  )
}

function Dot({ row }: { row: CalendarOccurrence }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'size-1.5 shrink-0 rounded-full',
        eventDotClasses(row.trigger.id, row.status !== 'paused'),
        isRecord(row) && 'opacity-50',
      )}
    />
  )
}

function MonthCell({
  date,
  rows,
  lastColumn,
  day,
  now,
  botName,
  openDay,
  openOccurrence,
}: Omit<Props, 'days' | 'events' | 'empty'> & {
  date: Date
  rows: CalendarOccurrence[]
  lastColumn: boolean
}) {
  const count = rows.length
  const isToday = sameDay(date, now)
  const outside = date.getMonth() !== day.getMonth()
  const shown = count > 3 ? 2 : 3

  return (
    <div
      className={clsx(
        'flex min-w-0 flex-col gap-0.5 border-b border-line-control/70 p-0.5 @2xl:p-1',
        !lastColumn && 'border-r',
        outside && 'bg-surface-sunken/50',
        isToday && 'bg-action-primary/[0.05]',
      )}
    >
      <BaseButton
        aria-label={dayLabel(date, count)}
        aria-current={isToday ? 'date' : undefined}
        onClick={() => openDay(date)}
        className={clsx(
          'flex min-w-0 flex-col items-center gap-1 rounded-md py-0.5 outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus @2xl:items-start @2xl:px-0.5',
          count > 0 && 'flex-1 @2xl:flex-none',
        )}
      >
        <span
          className={clsx(
            'flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs tabular-nums',
            isToday && 'bg-action-primary font-semibold text-inverse',
            outside && 'text-tertiary',
            !isToday && !outside && 'font-medium text-primary',
          )}
        >
          {date.getDate()}
        </span>
        {count > 0 && (
          <span
            aria-hidden
            className="flex max-w-full flex-wrap justify-center gap-0.5 @2xl:hidden"
          >
            {rows.slice(0, 4).map((row) => (
              <Dot key={row.key} row={row} />
            ))}
            {count > 4 && <span className="text-[9px] leading-[6px] text-secondary">+</span>}
          </span>
        )}
      </BaseButton>
      {count > 0 && (
        <ul className="hidden min-w-0 flex-col gap-px @2xl:flex">
          {rows.slice(0, shown).map((row) => {
            const label = occurrenceLabel(row, botName(row))

            return (
              <li key={row.key} className="min-w-0">
                <BaseButton
                  aria-label={label}
                  title={label}
                  onClick={() => openOccurrence(row.key)}
                  className="flex w-full min-w-0 items-center gap-1.5 rounded px-1 text-left text-[11px] leading-5 outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
                >
                  <Dot row={row} />
                  <time
                    dateTime={row.start.toISOString()}
                    className="shrink-0 tabular-nums text-secondary"
                  >
                    {formatEventTime(row.start)}
                  </time>
                  <span
                    className={clsx(
                      'min-w-0 flex-1 truncate',
                      row.status === 'scheduled' ? 'font-medium text-primary' : 'text-secondary',
                    )}
                  >
                    {row.trigger.name}
                  </span>
                  <StatusMark status={row.status} />
                </BaseButton>
              </li>
            )
          })}
          {count > shown && (
            <li>
              <BaseButton
                aria-label={`${t('Show more')} · ${dayFormat.format(date)} · ${t('Occurrences: {count}', { count: count - shown })}`}
                onClick={() => openDay(date)}
                className="w-full rounded px-1 text-left text-[11px] font-medium leading-5 text-secondary outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus"
              >
                {t('+{count} more', { count: count - shown })}
              </BaseButton>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
