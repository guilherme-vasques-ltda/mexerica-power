import { Button as BaseButton } from '@base-ui/react/button'
import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'

import { t } from '../../i18n'
import { dayKey, formatEventTime } from '../../views/triggers/calendar/model'

import { dayFormat } from './calendarData'
import { slotStart } from './newAutomation'

import type { CalendarSlot } from './newAutomation'
import type { KeyboardEvent } from 'react'

/** An empty time the person picked, and the button that was there. */
export type PickedSlot = { slot: CalendarSlot; element: HTMLElement }
export type PickSlot = (picked: PickedSlot) => void

const MORNING = 9

/**
 * The empty times of the grid, under its events: each half hour is a button that offers to create
 * something there. The whole layer is one Tab stop; the arrow keys walk through it.
 */
export function CalendarSlots({
  days,
  hours,
  height,
  onPick,
}: {
  days: Date[]
  hours: { hour: number; top: number }[]
  height: number
  onPick: PickSlot
}) {
  const layer = useRef<HTMLDivElement>(null)
  const times = hours.flatMap(({ hour, top }, index) => {
    const half = ((index + 1 < hours.length ? hours[index + 1].top : height) - top) / 2

    return [
      { hour, minute: 0, top, height: half },
      { hour, minute: 30, top: top + half, height: half },
    ]
  })
  const morning = times.findIndex(({ hour }) => hour === MORNING)
  const [chosen, setChosen] = useState<{ column: number; row: number }>()
  const column = Math.min(chosen?.column ?? 0, days.length - 1)
  const row = Math.min(chosen?.row ?? Math.max(morning, 0), times.length - 1)

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const forward = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1
    const move = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-forward, 0],
      ArrowRight: [forward, 0],
    }[event.key]

    if (!move) return
    event.preventDefault()
    event.stopPropagation()
    const next = {
      column: Math.min(Math.max(column + move[0], 0), days.length - 1),
      row: Math.min(Math.max(row + move[1], 0), times.length - 1),
    }

    setChosen(next)
    layer.current
      ?.querySelector<HTMLElement>(`[data-slot="${String(next.column)}-${String(next.row)}"]`)
      ?.focus()
  }

  return (
    <div
      ref={layer}
      role="group"
      aria-label={t('Empty times')}
      onKeyDown={onKeyDown}
      style={{ gridTemplateColumns: `repeat(${String(days.length)}, minmax(0, 1fr))` }}
      className="absolute inset-y-0 end-0 start-[var(--gutter)] grid"
    >
      {days.map((day, dayIndex) => (
        <div key={dayKey(day)} className="relative">
          {times.map((time, index) => {
            const slot = { day, hour: time.hour, minute: time.minute }
            const label = formatEventTime(slotStart(slot))

            return (
              <BaseButton
                key={index}
                data-slot={`${String(dayIndex)}-${String(index)}`}
                tabIndex={dayIndex === column && index === row ? 0 : -1}
                aria-haspopup="menu"
                aria-label={`${t('New automation')} · ${dayFormat.format(day)} · ${label}`}
                style={{ top: time.top, height: time.height }}
                onClick={(event) => {
                  setChosen({ column: dayIndex, row: index })
                  onPick({ slot, element: event.currentTarget })
                }}
                className="group absolute inset-x-0.5 flex items-center gap-1 rounded-md px-1.5 text-[11px] tabular-nums text-secondary outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
              >
                <span
                  aria-hidden
                  className="flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  <Plus className="size-3" />
                  {label}
                </span>
              </BaseButton>
            )
          })}
        </div>
      ))}
    </div>
  )
}
