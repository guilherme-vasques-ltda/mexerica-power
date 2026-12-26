import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { useLayoutEffect } from 'react'

import { useElementSize } from '../../grafana/useElementSize'
import { locale } from '../../i18n'
import { dayKey, formatEventTime, sameDay } from '../../views/triggers/calendar/model'

import { AllDayRow } from './AllDayRow'
import { dayFormat, dayLabel, isAllDay } from './calendarData'
import { Occurrence } from './CalendarOccurrence'
import { timeGrid } from './calendarPeriod'
import { CalendarSlots } from './CalendarSlots'

import type { CalendarEvent } from './calendarData'
import type { PickSlot } from './CalendarSlots'
import type { ReactNode } from 'react'

const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' })

export function CalendarTimeGrid({
  days: period,
  day,
  icon,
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
  icon: (row: CalendarEvent) => ReactNode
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
  const periodKey = dayKey(days[0])
  const initialTop = empty ? 0 : grid.initialTop

  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = initialTop
  }, [ref, initialTop, periodKey, single])

  const template = {
    gridTemplateColumns: `var(--gutter) repeat(${String(days.length)}, minmax(0, 1fr))`,
  }

  return (
    <div
      ref={ref}
      className="@container relative min-h-0 flex-1 overflow-y-auto [--gutter:3.5rem] [scroll-padding-top:4rem]"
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

      <div style={{ ...template, height: grid.height }} className="relative mb-5 mt-3 grid">
        <div aria-hidden className="relative">
          {grid.hours.map(({ hour, top }) => (
            <span
              key={hour}
              style={{ top }}
              className="absolute end-2.5 -translate-y-1/2 text-[11px] tabular-nums text-secondary"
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
              'pointer-events-none relative min-w-0 border-s border-line-control/55',
              sameDay(date, now) && 'bg-action-primary/[0.035]',
            )}
          >
            {grid.hours.map(({ hour, top }) => (
              <div
                key={hour}
                aria-hidden
                style={{ top }}
                className="pointer-events-none absolute inset-x-0 border-t border-line-control/55"
              />
            ))}
            {columns[index].map((row) => (
              <Occurrence
                key={row.key}
                row={row}
                icon={icon}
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
                className="pointer-events-none absolute -start-px end-0 z-0 border-t border-line-brand"
              >
                <span className="absolute -start-1 -top-1 size-1.5 rounded-full bg-line-brand" />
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
  const layout =
    'flex min-w-0 flex-col items-center justify-center gap-0.5 px-1 py-2 @2xl:flex-row @2xl:gap-1'
  const content = (
    <>
      <span
        className={clsx(
          'max-w-full truncate text-xs',
          isToday ? 'font-semibold text-link' : 'text-secondary',
        )}
      >
        {weekdayFormat.format(date)}
      </span>
      <span
        className={clsx(
          'flex h-[22px] min-w-6 items-center justify-center rounded-full px-1.5 text-sm tabular-nums',
          isToday && 'bg-action-primary font-semibold text-inverse',
          !isToday && (date < now ? 'text-secondary' : 'font-semibold text-primary'),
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
        selected !== undefined &&
          count > 0 &&
          'relative after:absolute after:bottom-0.5 after:size-1 after:rounded-full after:bg-action-primary',
        'rounded-md outline-none motion-safe:transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus',
      )}
    >
      {content}
    </BaseButton>
  )
}
