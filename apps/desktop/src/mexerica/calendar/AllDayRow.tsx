import { Button as BaseButton } from '@base-ui/react/button'
import clsx from 'clsx'

import { t } from '../../i18n'
import { dayKey, eventChipClasses } from '../../views/triggers/calendar/model'

import { dayFormat, eventName, isGoogleEvent, occurrenceLabel } from './calendarData'
import { SaveMark } from './SaveMark'
import { saveKey } from './savingState'
import { StatusMark } from './StatusMark'

import type { CalendarEvent } from './calendarData'
import type { CSSProperties } from 'react'

/** The strip above the hours with the day's all-day items (tasks due on a day); none, no strip. */
export function AllDayRow({
  days,
  rows,
  template,
  openOccurrence,
}: {
  days: Date[]
  rows: CalendarEvent[][]
  template: CSSProperties
  openOccurrence: (key: string) => void
}) {
  if (!rows.some((day) => day.length > 0)) return null

  return (
    <div style={template} className="grid border-t border-line-control/70 py-1">
      <span className="pr-1.5 pt-0.5 text-right text-[10.5px] text-secondary @2xl:pr-2.5">
        {t('All day')}
      </span>
      {rows.map((day, index) => (
        <div
          key={dayKey(days[index])}
          role="list"
          aria-label={`${dayFormat.format(days[index])} · ${t('All day')}`}
          className="flex min-w-0 flex-col gap-0.5 px-0.5 @2xl:px-1"
        >
          {day.map((row) => (
            <div key={row.key} role="listitem" className="min-w-0">
              <AllDayChip row={row} openOccurrence={openOccurrence} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function AllDayChip({
  row,
  openOccurrence,
}: {
  row: CalendarEvent
  openOccurrence: (key: string) => void
}) {
  const label = occurrenceLabel(row)

  return (
    <BaseButton
      data-event-key={isGoogleEvent(row) ? saveKey(row.google) : undefined}
      aria-label={label}
      title={label}
      onClick={() => openOccurrence(row.key)}
      className={clsx(
        'flex w-full min-w-0 items-center gap-1 rounded-md px-1.5 text-left text-[10.5px] leading-5 outline-none focus-visible:ring-2 focus-visible:ring-line-focus @2xl:text-[11px]',
        eventChipClasses(row.color, true),
      )}
    >
      <span className="min-w-0 flex-1 truncate font-medium text-primary">{eventName(row)}</span>
      {isGoogleEvent(row) && row.google.save ? (
        <SaveMark save={row.google.save} />
      ) : (
        <StatusMark row={row} />
      )}
    </BaseButton>
  )
}
