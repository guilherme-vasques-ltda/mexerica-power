import { useEffect, useMemo, useState } from 'react'

import { calendarDays, shiftCalendarPeriod } from './calendarPeriod'

import type { CalendarEvent } from './calendarData'
import type { CalendarViewMode } from './calendarPeriod'
import type { KeyboardEvent } from 'react'

export function useCalendarPeriodSelection(active: boolean, dataUpdatedAt: number) {
  const [clock, setClock] = useState(() => new Date())
  const [day, setDay] = useState(clock)
  const [mode, setMode] = useState<CalendarViewMode>('week')
  const [opened, setOpened] = useState<CalendarEvent>()
  const upcoming = mode === 'upcoming'
  const now = useMemo(
    () => new Date(Math.max(clock.getTime(), dataUpdatedAt)),
    [clock, dataUpdatedAt],
  )
  const periodDay = upcoming ? now : day
  const days = useMemo(() => calendarDays(mode, periodDay), [mode, periodDay])

  useEffect(() => {
    if (!active) return
    const refresh = () => {
      const next = new Date()

      setClock((previous) => (minuteOf(previous) === minuteOf(next) ? previous : next))
    }
    const timer = window.setInterval(refresh, 15_000)

    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)

    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [active])

  function selectDay(next: Date) {
    setDay(next)
    setOpened(undefined)
  }

  function changeMode(next: CalendarViewMode) {
    if (next === 'upcoming') setClock(new Date())
    setMode(next)
    setOpened(undefined)
  }

  function step(direction: -1 | 1) {
    if (mode === 'upcoming') return
    selectDay(shiftCalendarPeriod(mode, day, direction))
  }

  function goToday() {
    const today = new Date()

    setClock(today)
    selectDay(today)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!active || upcoming || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return
    if (
      event.defaultPrevented ||
      (event.target as HTMLElement).closest(
        'input, textarea, select, [role="combobox"], [role="listbox"], [contenteditable]',
      )
    )
      return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    } else if (event.key.toLowerCase() === 't') goToday()
  }

  return {
    day,
    mode,
    now,
    upcoming,
    periodDay,
    days,
    opened,
    setOpened,
    selectDay,
    changeMode,
    step,
    goToday,
    onKeyDown,
  }
}

const minuteOf = (date: Date) => Math.floor(date.getTime() / 60_000)
