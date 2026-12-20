// The detail of one of the person's own items on the grid: a reminder still to come or a personal
// task's due date. Read only: they are changed where they live (the conversation, My tasks).
import { t, locale } from '../../i18n'
import { zoneLabel } from '../../views/triggers/cronTime'

import { dayFormat, eventKindLabel, isAllDay } from './calendarData'

import type { ReminderOccurrence, TaskOccurrence } from './calendarPersonal'

const timeFormat = new Intl.DateTimeFormat(locale, {
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'shortOffset',
})

export function PersonalItemDetails({
  row,
  teamId,
  timeZone,
  target,
  onOpenConversation,
}: {
  row: ReminderOccurrence | TaskOccurrence
  teamId: string
  timeZone: string
  target?: { sessionId: string; title: string }
  onOpenConversation: (sessionId: string) => void
}) {
  const notes = 'task' in row ? row.task.notes : undefined

  return (
    <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
      <p>
        <time dateTime={row.start.toISOString()}>
          {dayFormat.format(row.start)}
          {isAllDay(row) ? ` · ${t('All day')}` : ` · ${timeFormat.format(row.start)}`}
        </time>
        {!isAllDay(row) && <> · {zoneLabel(timeZone, row.start)}</>}
      </p>
      <p>{eventKindLabel(row)}</p>
      {'reminder' in row && <p className="whitespace-pre-wrap break-words">{row.reminder.text}</p>}
      {notes && <p className="whitespace-pre-wrap break-words">{notes}</p>}
      {target && (
        <a
          className="inline-block max-w-full break-words rounded-sm text-primary underline focus-visible:ring-2 focus-visible:ring-line-focus"
          href={`/teams/${encodeURIComponent(teamId)}/agent/${encodeURIComponent(target.sessionId)}`}
          onClick={(event) => {
            event.preventDefault()
            onOpenConversation(target.sessionId)
          }}
        >
          {t('Open')}: {target.title}
        </a>
      )}
    </div>
  )
}
