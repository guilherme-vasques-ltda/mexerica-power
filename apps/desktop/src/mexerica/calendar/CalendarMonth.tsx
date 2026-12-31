import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'

import { locale, t } from '../../i18n'
import { dayKey, eventDotClasses, sameDay } from '../../views/triggers/calendar/model'

import {
  dayFormat,
  dayLabel,
  eventName,
  eventTime,
  isGoogleEvent,
  isRecord,
  occurrenceLabel,
} from './calendarData'
import { monthLines } from './monthLines'
import { SaveMark } from './SaveMark'
import { saveKey } from './savingState'
import { StatusMark } from './StatusMark'

import type { CalendarEvent } from './calendarData'
import type { ReactNode } from 'react'

const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' })

type Props = {
  days: Date[]
  day: Date
  now: Date
  events: Map<string, CalendarEvent[]>
  botName: (row: CalendarEvent) => string | undefined
  openDay: (date: Date) => void
  openOccurrence: (key: string) => void
  empty?: ReactNode
}

export function CalendarMonth({ days, events, empty, ...cell }: Props) {
  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div aria-hidden className="grid grid-cols-7 border-b border-line-control">
        {days.slice(0, 7).map((date) => (
          <span
            key={dayKey(date)}
            className="truncate px-1 py-2 text-center text-[11px] text-secondary first-letter:uppercase @2xl:px-2 @2xl:text-start"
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
        <div className="absolute left-1/2 top-24 z-10 w-max max-w-[90%] -translate-x-1/2">
          {empty}
        </div>
      )}
    </div>
  )
}

function Dot({ row }: { row: CalendarEvent }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'size-1.5 shrink-0 rounded-full',
        eventDotClasses(row.color, row.status !== 'paused'),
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
  rows: CalendarEvent[]
  lastColumn: boolean
}) {
  const count = rows.length
  const isToday = sameDay(date, now)
  const outside = date.getMonth() !== day.getMonth()
  const lines = monthLines(rows, now)
  const shown = lines.length > 3 ? 2 : 3
  const more = lines.slice(shown).reduce((total, line) => total + line.count, 0)

  return (
    <div
      className={clsx(
        'flex min-w-0 flex-col gap-0.5 border-b border-line-control/70 p-0.5 @2xl:p-1',
        !lastColumn && 'border-e',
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
            {lines.slice(0, 4).map(({ key, row }) => (
              <Dot key={key} row={row} />
            ))}
            {lines.length > 4 && <span className="text-[9px] leading-[6px] text-secondary">+</span>}
          </span>
        )}
      </BaseButton>
      {count > 0 && (
        <ul className="hidden min-w-0 flex-col gap-px @2xl:flex">
          {lines.slice(0, shown).map(({ key, row, count: slots }) => {
            const grouped = slots > 1
            const name = eventName(row)
            const bot = botName(row)
            const times = grouped ? t('{count} times|monthSchedule', { count: slots }) : undefined
            const label = grouped
              ? [name, bot, dayFormat.format(date), times, t('Open day view')]
                  .filter(Boolean)
                  .join(' · ')
              : occurrenceLabel(row, bot)

            return (
              <li key={key} className="min-w-0">
                <BaseButton
                  data-event-key={isGoogleEvent(row) ? saveKey(row.google) : undefined}
                  aria-label={label}
                  title={label}
                  onClick={() => (grouped ? openDay(date) : openOccurrence(row.key))}
                  className="flex w-full min-w-0 items-center gap-1.5 rounded px-1 text-start text-[11px] leading-5 outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
                >
                  <Dot row={row} />
                  {!grouped && (
                    <time
                      dateTime={row.start.toISOString()}
                      className="shrink-0 tabular-nums text-secondary"
                    >
                      {eventTime(row)}
                    </time>
                  )}
                  <bdi
                    className={clsx(
                      'min-w-0 truncate',
                      !grouped && 'flex-1',
                      row.status === 'scheduled' ? 'font-medium text-primary' : 'text-secondary',
                    )}
                  >
                    {name}
                  </bdi>
                  {grouped ? (
                    <span className="shrink-0 whitespace-nowrap tabular-nums text-secondary">
                      · {times}
                    </span>
                  ) : isGoogleEvent(row) && row.google.save ? (
                    <SaveMark save={row.google.save} />
                  ) : (
                    <StatusMark row={row} />
                  )}
                </BaseButton>
              </li>
            )
          })}
          {more > 0 && (
            <li>
              <BaseButton
                aria-label={`${t('Show more')} · ${dayLabel(date, more)}`}
                onClick={() => openDay(date)}
                className="w-full rounded px-1 text-start text-[11px] font-medium leading-5 text-secondary outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus"
              >
                {t('+{count} more', { count: more })}
              </BaseButton>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
