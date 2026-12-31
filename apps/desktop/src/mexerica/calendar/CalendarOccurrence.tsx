// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'

import { t } from '../../i18n'
import { eventChipClasses, eventDotClasses } from '../../views/triggers/calendar/model'

import {
  eventKindLabel,
  eventName,
  eventTime,
  isAutomationEvent,
  isGoogleEvent,
  isRecord,
  isTaskEvent,
  occurrenceLabel,
} from './calendarData'
import { BLOCK_HEIGHT } from './calendarPeriod'
import { SaveMark } from './SaveMark'
import { saveKey } from './savingState'
import { StatusMark } from './StatusMark'

import type { CalendarEvent } from './calendarData'
import type { ReactNode } from 'react'

export function Occurrence({
  row,
  icon,
  top,
  bot,
  single,
  compact,
  openOccurrence,
}: {
  row: CalendarEvent
  icon: (row: CalendarEvent) => ReactNode
  top: number
  bot?: string
  single: boolean
  /** Narrow columns of a partial week: the room of the source square goes to the title. */
  compact: boolean
  openOccurrence: (key: string) => void
}) {
  const label = occurrenceLabel(row, bot)
  const past = isRecord(row)
  const paused = row.status === 'paused'
  const time = eventTime(row)
  const save = isGoogleEvent(row) ? row.google.save : undefined

  return (
    <div
      role="listitem"
      style={{ top, height: BLOCK_HEIGHT }}
      className="pointer-events-auto absolute inset-x-0.5 z-[1] rounded-md bg-surface-sheet @2xl:inset-x-[3px]"
    >
      <BaseButton
        data-event-key={isGoogleEvent(row) ? saveKey(row.google) : undefined}
        aria-label={label}
        title={label}
        onClick={() => openOccurrence(row.key)}
        className={clsx(
          compact ? 'ps-1 pe-0.5' : 'ps-1.5 pe-1',
          'relative flex size-full min-w-0 items-center gap-1 @4xl:gap-1.5 overflow-hidden rounded-md text-start text-xs outline-none motion-safe:transition-shadow hover:ring-1 hover:ring-line-focus focus-visible:ring-2 focus-visible:ring-line-focus',
          past && 'bg-state-hover',
          paused && 'border border-dashed border-line-control bg-surface-sheet',
          !past && !paused && eventChipClasses(row.color, true),
          save && save.side === 'asked' && 'border border-dashed border-line-focus',
        )}
      >
        <span
          aria-hidden
          className={clsx('absolute inset-y-0 start-0 w-0.5', eventDotClasses(row.color, true))}
        />
        {!compact && (
          <span
            aria-hidden
            className={clsx(
              'flex size-4 shrink-0 items-center justify-center rounded-[4px] text-primary [&_svg]:size-3 [&_svg]:text-primary',
              eventDotClasses(row.color, true),
            )}
          >
            {isAutomationEvent(row) ? icon(row) : <StatusMark row={row} />}
          </span>
        )}
        <time
          dateTime={row.start.toISOString()}
          className="shrink-0 text-xs font-normal tabular-nums text-secondary"
        >
          {time}
        </time>
        <strong
          dir="auto"
          className={clsx(
            'min-w-0 truncate font-semibold',
            past || paused ? 'text-secondary' : 'text-primary',
            isTaskEvent(row) && row.status === 'done' && 'line-through',
          )}
        >
          {eventName(row)}
        </strong>
        {single && (
          <span className="truncate text-secondary">
            · {bot ?? t('Unknown destination')} · {eventKindLabel(row)}
          </span>
        )}
        {save && (
          <span className="ms-auto flex min-w-0 shrink-0 ps-0.5">
            <SaveMark save={save} text={single} />
          </span>
        )}
        {isAutomationEvent(row) && row.status !== 'scheduled' && (
          <span className="ms-auto shrink-0">
            <StatusMark row={row} />
          </span>
        )}
      </BaseButton>
    </div>
  )
}
