import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { locale, t } from '../../i18n'
import { addDays, dayKey, sameDay, startOfDay } from '../../views/triggers/calendar/model'

import { dayFormat } from './calendarData'
import { calendarDays, shiftCalendarPeriod } from './calendarPeriod'

import type { KeyboardEvent } from 'react'

const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' })
const initialFormat = new Intl.DateTimeFormat(locale, { weekday: 'narrow' })
const nameFormat = new Intl.DateTimeFormat(locale, { weekday: 'long' })
const steps: Partial<Record<string, number>> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
}
const pages: Partial<Record<string, -1 | 1>> = { PageUp: -1, PageDown: 1 }

/**
 * The month beside the grid: its arrows page this month alone, a day moves the grid there.
 * Days with an automation carry a dot; the week the grid shows is shaded.
 */
export function MiniMonth({
  day,
  now,
  range,
  marked,
  onSelect,
  onToday,
}: {
  day: Date
  now: Date
  range?: [Date, Date]
  marked: (start: Date, end: Date) => ReadonlySet<string>
  onSelect: (date: Date) => void
  onToday: () => void
}) {
  const [month, setMonth] = useState(() => startOfDay(day))
  const [focused, setFocused] = useState(() => startOfDay(day))
  const grid = useRef<HTMLDivElement>(null)
  const moveFocus = useRef(false)
  const days = useMemo(() => calendarDays('month', month), [month])
  const marks = useMemo(() => marked(days[0], addDays(days[days.length - 1], 1)), [days, marked])
  const inMonth = (date: Date) => date.getMonth() === month.getMonth()

  const [shownDay, setShownDay] = useState(day)

  if (shownDay !== day) {
    setShownDay(day)
    setMonth(startOfDay(day))
    setFocused(startOfDay(day))
  }

  useLayoutEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    grid.current?.querySelector<HTMLElement>(`[data-day="${dayKey(focused)}"]`)?.focus()
  }, [focused, month])

  function page(direction: -1 | 1) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + direction, 1))
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const step = steps[event.key]
    const months = pages[event.key]
    let next: Date | undefined

    if (step !== undefined) next = addDays(focused, step)
    else if (months !== undefined) next = shiftCalendarPeriod('month', focused, months)
    if (!next) return
    event.preventDefault()
    event.stopPropagation()
    moveFocus.current = true
    setFocused(next)
    if (next.getMonth() !== month.getMonth() || next.getFullYear() !== month.getFullYear())
      setMonth(next)
  }

  const tabbable = days.some((date) => sameDay(date, focused) && inMonth(date))
    ? focused
    : new Date(month.getFullYear(), month.getMonth(), 1)

  return (
    <section aria-label={t('Mini calendar')} className="flex flex-col gap-1">
      <div className="flex items-center gap-0.5">
        <h2 className="min-w-0 flex-1 truncate ps-1 text-[15px] font-semibold text-primary first-letter:uppercase">
          {monthFormat.format(month)}
        </h2>
        <Button variant="ghost" size="xs" onClick={onToday}>
          {t('Today')}
        </Button>
        <IconButton
          size="sm"
          label={t('Previous month')}
          icon={<ChevronLeft className="rtl:rotate-180" aria-hidden />}
          onClick={() => page(-1)}
        />
        <IconButton
          size="sm"
          label={t('Next month')}
          icon={<ChevronRight className="rtl:rotate-180" aria-hidden />}
          onClick={() => page(1)}
        />
      </div>
      <div aria-hidden className="grid grid-cols-7">
        {days.slice(0, 7).map((date) => (
          <span
            key={dayKey(date)}
            title={nameFormat.format(date)}
            className="py-1 text-center text-xs text-tertiary"
          >
            {initialFormat.format(date)}
          </span>
        ))}
      </div>
      <div
        ref={grid}
        role="group"
        aria-label={monthFormat.format(month)}
        className="grid grid-cols-7 gap-y-0.5"
        onKeyDown={onKeyDown}
      >
        {days.map((date) => {
          const key = dayKey(date)
          const isToday = sameDay(date, now)
          const selected = sameDay(date, day)
          const shaded = range && date >= range[0] && date < range[1]
          const hasEvents = marks.has(key)

          return (
            <BaseButton
              key={key}
              data-day={key}
              tabIndex={sameDay(date, tabbable) ? 0 : -1}
              aria-label={
                hasEvents
                  ? `${dayFormat.format(date)} · ${t('Has automations')}`
                  : dayFormat.format(date)
              }
              aria-current={isToday ? 'date' : undefined}
              aria-pressed={selected}
              onClick={() => {
                setFocused(startOfDay(date))
                onSelect(date)
              }}
              className={clsx(
                'relative flex h-8 items-center justify-center text-[13px] motion-safe:transition-colors tabular-nums outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-line-focus',
                shaded
                  ? 'bg-state-hover first:rounded-s-md last:rounded-e-md'
                  : 'rounded-md hover:bg-state-hover',
              )}
            >
              <span
                className={clsx(
                  'flex size-6 items-center justify-center rounded-full',
                  isToday && 'bg-action-primary font-semibold text-inverse',
                  !isToday &&
                    selected &&
                    'bg-state-selected font-semibold text-primary ring-1 ring-line-control',
                  !isToday && !selected && (inMonth(date) ? 'text-primary' : 'text-tertiary'),
                )}
              >
                {date.getDate()}
              </span>
              {hasEvents && (
                <span
                  aria-hidden
                  className={clsx(
                    'absolute bottom-0 left-1/2 size-1 -translate-x-1/2 rounded-full',
                    inMonth(date) ? 'bg-line-brand' : 'bg-line-brand/50',
                  )}
                />
              )}
            </BaseButton>
          )
        })}
      </div>
    </section>
  )
}
