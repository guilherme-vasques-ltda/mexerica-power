import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { Workflow } from 'lucide-react'

import { useElementSize } from '../../grafana/useElementSize'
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
  isAutomationEvent,
  isRecord,
  isTaskEvent,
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
  days: period,
  day,
  selectDay,
  now,
  events,
  botName,
  openDay,
  openOccurrence,
  pickSlot,
  empty,
}: {
  days: Date[]
  day: Date
  selectDay: (date: Date) => void
  now: Date
  events: Map<string, CalendarEvent[]>
  botName: (row: CalendarEvent) => string | undefined
  openDay: (date: Date) => void
  openOccurrence: (key: string) => void
  pickSlot: PickSlot
  empty?: ReactNode
}) {
  const { ref, width } = useElementSize<HTMLDivElement>()
  const compact = period.length === 7 && width > 0 && width < 720
  const days = compact ? [day] : period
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
    <div
      ref={ref}
      className="@container relative min-h-0 flex-1 overflow-y-auto [--gutter:2.5rem] @2xl:[--gutter:3.5rem]"
    >
      <div className="sticky top-0 z-20 border-b border-line-control bg-surface-sheet">
        <div
          style={compact ? undefined : template}
          className={compact ? 'grid grid-cols-7' : 'grid'}
        >
          {!compact && <span />}
          {period.map((date) => (
            <DayHeader
              key={dayKey(date)}
              date={date}
              now={now}
              count={events.get(dayKey(date))?.length ?? 0}
              selected={compact ? sameDay(day, date) : undefined}
              openDay={compact ? selectDay : single ? undefined : openDay}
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
              className="absolute end-1.5 -translate-y-1/2 text-xs tabular-nums text-secondary @2xl:end-2.5"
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
              'pointer-events-none relative min-w-0 border-s border-line-control/70',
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
                className="pointer-events-none absolute -start-px end-0 z-0 border-t-2 border-line-brand"
              >
                <span className="absolute -start-1 -top-[5px] size-2 rounded-full bg-line-brand" />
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
  selected,
  openDay,
}: {
  date: Date
  now: Date
  count: number
  selected?: boolean
  openDay?: (date: Date) => void
}) {
  const isToday = sameDay(date, now)
  const past = !isToday && date < now
  const layout =
    'flex min-w-0 flex-col items-center gap-0.5 px-1 py-2 @2xl:flex-row @2xl:items-center @2xl:gap-1.5 @2xl:px-2.5'
  const content = (
    <>
      <span
        className={clsx(
          'max-w-full truncate text-[13px] first-letter:uppercase',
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
      aria-pressed={selected}
      aria-current={isToday ? 'date' : undefined}
      onClick={() => openDay(date)}
      className={clsx(
        layout,
        selected && 'bg-state-selected',
        'rounded-md outline-none motion-safe:transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus',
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
          'relative flex size-full min-w-0 flex-col justify-center overflow-hidden rounded-md ps-2 pe-1 text-start text-[13px] leading-4 outline-none motion-safe:transition-shadow hover:ring-1 hover:ring-line-focus focus-visible:ring-2 focus-visible:ring-line-focus',
          past && 'bg-state-hover',
          paused && 'border border-dashed border-line-control bg-surface-sheet',
          !past && !paused && eventChipClasses(row.color, true),
        )}
      >
        <span
          aria-hidden
          className={clsx(
            'absolute inset-y-0 start-0 w-[3px]',
            eventDotClasses(row.color, true),
            (past || paused) && 'opacity-45',
          )}
        />
        <span className="flex w-full items-center gap-1 text-xs text-secondary">
          {isAutomationEvent(row) && <Workflow aria-hidden className="size-3 shrink-0" />}
          <time dateTime={row.start.toISOString()} className="truncate tabular-nums">
            {time}
          </time>
          {single && (
            <span className="truncate">
              {' '}
              · {bot ?? t('Unknown destination')} · {eventKindLabel(row)}
            </span>
          )}
          <span className="ms-auto">
            <StatusMark row={row} />
          </span>
        </span>
        <strong
          dir="auto"
          className={clsx(
            'w-full truncate font-semibold',
            past || paused ? 'text-secondary' : 'text-primary',
            isTaskEvent(row) && row.status === 'done' && 'line-through',
          )}
        >
          {eventName(row)}
        </strong>
      </BaseButton>
    </div>
  )
}
