import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'

import { locale, t } from '../../i18n'
import {
  dayKey,
  eventChipClasses,
  eventDotClasses,
  formatEventTime,
  sameDay,
} from '../../views/triggers/calendar/model'

import { AllDayRow } from './AllDayRow'
import {
  dayFormat,
  dayLabel,
  eventKindLabel,
  eventName,
  eventTime,
  isAllDay,
  isGeneratedEvent,
  isRecord,
  occurrenceLabel,
} from './calendarData'
import { BLOCK_HEIGHT, timeGrid } from './calendarPeriod'
import { CalendarSlots } from './CalendarSlots'
import { StatusMark } from './StatusMark'

import type { CalendarEvent } from './calendarData'
import type { PickSlot } from './CalendarSlots'
import type { ReactNode } from 'react'

const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' })

export function CalendarTimeGrid({
  days,
  now,
  events,
  botName,
  openDay,
  openOccurrence,
  pickSlot,
  empty,
}: {
  days: Date[]
  now: Date
  events: Map<string, CalendarEvent[]>
  botName: (row: CalendarEvent) => string | undefined
  openDay: (date: Date) => void
  openOccurrence: (key: string) => void
  pickSlot: PickSlot
  empty?: ReactNode
}) {
  const single = days.length === 1
  const all = days.map((date) => events.get(dayKey(date)) ?? [])
  const columns = all.map((rows) => rows.filter((row) => !isAllDay(row)))
  const allDay = all.map((rows) => rows.filter(isAllDay))
  const today = days.find((date) => sameDay(date, now))
  const grid = timeGrid(columns, today && now)
  const template = {
    gridTemplateColumns: `var(--gutter) repeat(${String(days.length)}, minmax(0, 1fr))`,
  }

  return (
    <div className="@container relative min-h-0 flex-1 overflow-y-auto [--gutter:2.5rem] @2xl:[--gutter:3.5rem]">
      <div className="sticky top-0 z-20 border-b border-line-control bg-surface-sheet">
        <div style={template} className="grid">
          <span />
          {days.map((date, index) => (
            <DayHeader
              key={dayKey(date)}
              date={date}
              now={now}
              count={all[index].length}
              openDay={single ? undefined : openDay}
            />
          ))}
        </div>
        <AllDayRow days={days} rows={allDay} template={template} openOccurrence={openOccurrence} />
      </div>

      <div style={{ ...template, height: grid.height }} className="relative mb-6 mt-2 grid">
        <div aria-hidden className="relative">
          {grid.hours.map(({ hour, top }) => (
            <span
              key={hour}
              style={{ top }}
              className="absolute right-1.5 -translate-y-1/2 text-[10.5px] tabular-nums text-secondary @2xl:right-2.5"
            >
              {formatEventTime(new Date(2000, 0, 1, hour))}
            </span>
          ))}
        </div>
        <CalendarSlots days={days} hours={grid.hours} height={grid.height} onPick={pickSlot} />
        {days.map((date, index) => (
          <div
            key={dayKey(date)}
            role="list"
            aria-label={dayFormat.format(date)}
            className={clsx(
              'pointer-events-none relative min-w-0 border-l border-line-control/70',
              sameDay(date, now) && 'bg-action-primary/[0.04]',
            )}
          >
            {grid.hours.map(({ hour, top }) => (
              <div
                key={hour}
                aria-hidden
                style={{ top }}
                className="pointer-events-none absolute inset-x-0 border-t border-line-control/70"
              />
            ))}
            {columns[index].map((row) => (
              <Occurrence
                key={row.key}
                row={row}
                top={grid.tops.get(row.key) ?? 0}
                bot={botName(row)}
                single={single}
                openOccurrence={openOccurrence}
              />
            ))}
            {sameDay(date, now) && grid.now !== undefined && (
              <div
                aria-hidden
                style={{ top: grid.now }}
                className="pointer-events-none absolute -left-px right-0 z-0 border-t-2 border-line-brand"
              >
                <span className="absolute -left-1 -top-[5px] size-2 rounded-full bg-line-brand" />
              </div>
            )}
          </div>
        ))}
        {empty && (
          <div className="absolute left-1/2 top-16 z-10 w-max max-w-[90%] -translate-x-1/2">
            {empty}
          </div>
        )}
      </div>
    </div>
  )
}

function DayHeader({
  date,
  now,
  count,
  openDay,
}: {
  date: Date
  now: Date
  count: number
  openDay?: (date: Date) => void
}) {
  const isToday = sameDay(date, now)
  const past = !isToday && date < now
  const layout =
    'flex min-w-0 flex-col items-center gap-0.5 px-1 py-2 @2xl:flex-row @2xl:items-baseline @2xl:gap-1.5 @2xl:px-2.5'
  const content = (
    <>
      <span
        className={clsx(
          'text-[11px] first-letter:uppercase',
          isToday ? 'font-semibold text-primary' : 'text-secondary',
        )}
      >
        {weekdayFormat.format(date)}
      </span>
      <span
        className={clsx(
          'flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-sm tabular-nums',
          isToday && 'bg-action-primary font-semibold text-inverse',
          past && 'text-secondary',
          !isToday && !past && 'font-semibold text-primary',
        )}
      >
        {date.getDate()}
      </span>
    </>
  )

  if (!openDay) {
    return (
      <div aria-hidden className={layout}>
        {content}
      </div>
    )
  }

  return (
    <BaseButton
      aria-label={dayLabel(date, count)}
      aria-current={isToday ? 'date' : undefined}
      onClick={() => openDay(date)}
      className={clsx(
        layout,
        'rounded-md outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus',
      )}
    >
      {content}
    </BaseButton>
  )
}

function Occurrence({
  row,
  top,
  bot,
  single,
  openOccurrence,
}: {
  row: CalendarEvent
  top: number
  bot?: string
  single: boolean
  openOccurrence: (key: string) => void
}) {
  const label = occurrenceLabel(row, bot)
  const past = isRecord(row)
  const generated = isGeneratedEvent(row)
  const paused = row.status === 'paused'
  const time = eventTime(row)

  return (
    <div
      role="listitem"
      style={{ top, height: BLOCK_HEIGHT }}
      className="pointer-events-auto absolute inset-x-0.5 z-[1] rounded-md bg-surface-sheet @2xl:inset-x-1"
    >
      <BaseButton
        aria-label={label}
        title={label}
        onClick={() => openOccurrence(row.key)}
        className={clsx(
          'relative flex size-full min-w-0 flex-col justify-center overflow-hidden rounded-md pl-1.5 pr-0.5 text-left text-[10.5px] leading-4 @2xl:text-[11px] outline-none transition-shadow hover:z-10 hover:shadow-md focus-visible:ring-2 focus-visible:ring-line-focus @2xl:pl-2.5 @2xl:pr-1.5',
          past && 'bg-state-hover',
          paused && 'border border-dashed border-line-control bg-surface-sheet',
          !past && !paused && (generated ? 'bg-surface-sunken' : eventChipClasses(row.color, true)),
        )}
      >
        <span
          aria-hidden
          className={clsx(
            'absolute inset-y-0 left-0 w-[3px]',
            eventDotClasses(row.color, true),
            (past || paused) && 'opacity-45',
          )}
        />
        <span
          className={clsx(
            'flex min-w-0 gap-1',
            single
              ? 'items-center'
              : 'flex-col items-start gap-0 @2xl:flex-row @2xl:items-center @2xl:gap-1',
          )}
        >
          <strong
            className={clsx(
              'min-w-0 flex-1 truncate',
              !single && 'hidden @2xl:block',
              past || paused ? 'font-medium text-secondary' : 'font-semibold text-primary',
            )}
          >
            {eventName(row)}
          </strong>
          <time
            dateTime={row.start.toISOString()}
            className={clsx('tabular-nums text-primary', single ? 'hidden' : '@2xl:hidden')}
          >
            {time}
          </time>
          <StatusMark row={row} />
        </span>
        <span
          aria-hidden
          className={clsx('truncate text-secondary', !single && 'hidden @2xl:block')}
        >
          {[
            generated && t('Auto Generated'),
            bot ?? t('Unknown destination'),
            time,
            single && eventKindLabel(row),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </BaseButton>
    </div>
  )
}
