import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'
import { eventChipClasses, eventDotClasses } from '../../views/triggers/calendar/model'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { dayFormat, statusLabels } from './calendarData'
import { CalendarMonth } from './CalendarMonth'
import { CalendarTimeGrid } from './CalendarTimeGrid'
import { StatusMark } from './StatusMark'

import type { CalendarEvent } from './calendarData'
import type { CalendarViewMode } from './calendarPeriod'
import type { PickSlot } from './CalendarSlots'
import type { ReactNode } from 'react'

const weekFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
const modes = [
  { value: 'month', label: t('Month') },
  { value: 'week', label: t('Week') },
  { value: 'day', label: t('Day') },
  { value: 'upcoming', label: t('Next 7 days') },
] as const
const legend = ['scheduled', 'paused', 'started', 'missed'] as const
const legendColor = 'legend'

export function CalendarPeriod({
  mode,
  onMode,
  days,
  day,
  now,
  events,
  notice,
  empty,
  upcoming,
  botName,
  selectDay,
  openDay,
  openOccurrence,
  pickSlot,
  step,
  goToday,
}: {
  mode: CalendarViewMode
  onMode: (mode: CalendarViewMode) => void
  days: Date[]
  day: Date
  now: Date
  events: Map<string, CalendarEvent[]>
  notice?: ReactNode
  empty?: ReactNode
  upcoming?: ReactNode
  botName: (row: CalendarEvent) => string | undefined
  selectDay: (date: Date) => void
  openDay: (date: Date) => void
  openOccurrence: (key: string) => void
  pickSlot: PickSlot
  step: (direction: -1 | 1) => void
  goToday: () => void
}) {
  useClockPresentation()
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

  const title =
    mode === 'upcoming'
      ? null
      : {
          month: () => monthFormat.format(day),
          week: () => weekFormat.formatRange(days[0], days[6]),
          day: () => dayFormat.format(day),
        }[mode]()
  const grid = { days, now, events, botName, openOccurrence, empty, openDay: showDay }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-control px-3 py-2 sm:px-5">
        {mode !== 'upcoming' && (
          <>
            <div className="flex items-center gap-0.5">
              <IconButton
                label={mode === 'week' ? t('Previous week') : t('Previous')}
                shortcut="←"
                aria-keyshortcuts="ArrowLeft"
                icon={<ChevronLeft className="rtl:rotate-180" aria-hidden />}
                onClick={() => step(-1)}
              />
              <Button variant="ghost" size="sm" aria-keyshortcuts="T" onClick={goToday}>
                {t('Today')}
              </Button>
              <IconButton
                label={mode === 'week' ? t('Next week') : t('Next')}
                shortcut="→"
                aria-keyshortcuts="ArrowRight"
                icon={<ChevronRight className="rtl:rotate-180" aria-hidden />}
                onClick={() => step(1)}
              />
            </div>
            <h2
              ref={heading}
              tabIndex={-1}
              aria-live="polite"
              className="min-w-0 rounded-sm text-[15px] font-semibold text-primary outline-none first-letter:uppercase focus-visible:ring-2 focus-visible:ring-line-focus"
            >
              {title}
            </h2>
          </>
        )}
        <div
          role="group"
          aria-label={t('View')}
          className="ms-auto flex min-w-0 flex-wrap items-center gap-0.5 rounded-lg bg-surface-sunken p-0.5"
        >
          {modes.map(({ value, label }) => (
            <Button
              key={value}
              variant={mode === value ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={mode === value}
              onClick={() => onMode(value)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {notice ??
        (mode === 'upcoming' ? (
          upcoming
        ) : mode === 'month' ? (
          <CalendarMonth {...grid} day={day} />
        ) : (
          <CalendarTimeGrid {...grid} day={day} selectDay={selectDay} pickSlot={pickSlot} />
        ))}
      {mode !== 'upcoming' && !notice && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line-control px-5 py-2">
          <ul
            aria-label={t('Status')}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-secondary"
          >
            {legend.map((status) => (
              <li key={status} className="flex items-center gap-1.5">
                {status === 'scheduled' || status === 'paused' ? (
                  <span
                    aria-hidden
                    className={clsx(
                      'relative h-2.5 w-3.5 overflow-hidden rounded-[3px]',
                      status === 'scheduled'
                        ? eventChipClasses(legendColor, true)
                        : 'border border-dashed border-line-control',
                    )}
                  >
                    {status === 'scheduled' && (
                      <span
                        className={clsx(
                          'absolute inset-y-0 start-0 w-0.5',
                          eventDotClasses(legendColor, true),
                        )}
                      />
                    )}
                  </span>
                ) : (
                  <StatusMark status={status} />
                )}
                {statusLabels[status]}
              </li>
            ))}
          </ul>
          <span className="text-xs font-semibold text-link tabular-nums">
            {t('Today')} · {clockLabel(now)}
          </span>
        </footer>
      )}
    </section>
  )
}
