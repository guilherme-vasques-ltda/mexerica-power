import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { eventChipClasses, eventDotClasses } from '../../views/triggers/calendar/model'
import { clockLabel, useClockPresentation } from '../clock-format/preference'

import { dayFormat, statusLabels } from './calendarData'
import { CalendarMonth } from './CalendarMonth'
import { CalendarTimeGrid } from './CalendarTimeGrid'
import { FreshnessNotice } from './FreshnessNotice'
import { StatusMark } from './StatusMark'

import type { CalendarEvent } from './calendarData'
import type { CalendarViewMode } from './calendarPeriod'
import type { PickSlot } from './CalendarSlots'
import type { ComponentProps, ReactNode } from 'react'

const weekFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
const modes: { value: CalendarViewMode; label: string }[] = [
  { value: 'month', label: t('Month') },
  { value: 'week', label: t('Week') },
  { value: 'day', label: t('Day') },
  { value: 'upcoming', label: t('Next 7 days') },
]
const legend = ['scheduled', 'paused', 'started', 'missed'] as const
const legendColor = 'legend'

export function CalendarPeriod({
  tabs,
  sidebar,
  zone,
  controls,
  create,
  icon,
  mode,
  onMode,
  days,
  day,
  now,
  events,
  notice,
  freshness,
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
  tabs: ReactNode
  sidebar: ReactNode
  zone: string
  controls: ReactNode
  create: ReactNode
  icon: (row: CalendarEvent) => ReactNode
  mode: CalendarViewMode
  onMode: (mode: CalendarViewMode) => void
  days: Date[]
  day: Date
  now: Date
  events: Map<string, CalendarEvent[]>
  notice?: ReactNode
  freshness?: Omit<ComponentProps<typeof FreshnessNotice>, 'focusTitle'>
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

  const focusTitle = useCallback(() => heading.current?.focus(), [])

  function showDay(date: Date) {
    moveFocus.current = true
    openDay(date)
  }

  const title = {
    month: () => monthFormat.format(day),
    week: () => weekFormat.formatRange(days[0], days[6]),
    day: () => dayFormat.format(day),
    upcoming: () => weekFormat.formatRange(days[0], days[6]),
  }[mode]()
  const grid = { days, now, events, botName, openOccurrence, empty, openDay: showDay }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex flex-wrap items-end justify-between gap-3 px-4 pb-3 pt-5 @3xl:px-7 @3xl:pt-7">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-primary">
              {t('Calendar|deviceApp')}
            </h1>
            {tabs}
          </div>
          <h2
            ref={heading}
            data-period-title
            tabIndex={-1}
            aria-live="polite"
            className="mt-1 rounded-sm text-sm text-secondary outline-none first-letter:uppercase focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            {title}
          </h2>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <AppSelect
            size="sm"
            ariaLabel={t('View')}
            value={mode}
            options={modes}
            onValueChange={(value) => {
              const next = modes.find((option) => option.value === value)

              if (next) onMode(next.value)
            }}
          />
          {controls}
          {mode !== 'upcoming' && (
            <div className="flex items-center gap-0.5 border-s border-line-control ps-2">
              <IconButton
                label={mode === 'week' ? t('Previous week') : t('Previous')}
                shortcut="←"
                aria-keyshortcuts="ArrowLeft"
                icon={<ChevronLeft className="rtl:rotate-180" aria-hidden />}
                onClick={() => step(-1)}
              />
              <Button variant="ghost" size="xs" aria-keyshortcuts="T" onClick={goToday}>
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
          )}
          {create}
        </div>
      </header>
      <div className="flex min-h-0 min-w-0 flex-1">
        {sidebar}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col px-2 @3xl:px-4">
          {!notice && freshness && <FreshnessNotice {...freshness} focusTitle={focusTitle} />}
          {notice ??
            (mode === 'upcoming' ? (
              upcoming
            ) : mode === 'month' ? (
              <CalendarMonth {...grid} day={day} />
            ) : (
              <CalendarTimeGrid
                {...grid}
                icon={icon}
                day={day}
                selectDay={selectDay}
                pickSlot={pickSlot}
              />
            ))}
          {!notice && (
            <footer className="flex flex-wrap items-center justify-between gap-1 px-2 py-1">
              {mode !== 'upcoming' && (
                <ul
                  aria-label={t('Status')}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-secondary"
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
              )}
              <span className="ms-auto text-[11px] text-secondary tabular-nums">
                <span className="sr-only">{t('Time zone')} </span>
                {zone} · {clockLabel(now)}
              </span>
            </footer>
          )}
        </div>
      </div>
    </section>
  )
}
