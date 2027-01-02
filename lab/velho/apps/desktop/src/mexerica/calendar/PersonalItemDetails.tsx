// The detail of one of the person's own items on the grid: a reminder still to come or a personal
// task, by its due date or the time set aside for it. Only that time changes here; the rest is
// changed where it lives (the conversation, My tasks).
import { t, locale } from '../../i18n'
import { zoneLabel } from '../../views/triggers/cronTime'

import { blockEnd } from '../personal-tasks/reserved'

import { dayFormat, eventKindLabel, isAllDay } from './calendarData'
import { TaskTime } from './TaskTime'

import type { ReminderOccurrence, TaskOccurrence } from './calendarPersonal'
import type { PersonalTasks } from './personalClient'

const timeFormat = new Intl.DateTimeFormat(locale, {
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'shortOffset',
})

export function PersonalItemDetails({
  row,
  teamId,
  userId,
  timeZone,
  target,
  personalTasks,
  onOpenConversation,
}: {
  row: ReminderOccurrence | TaskOccurrence
  teamId: string
  userId: string
  timeZone: string
  target?: { sessionId: string; title: string }
  personalTasks?: PersonalTasks
  onOpenConversation: (sessionId: string) => void
}) {
  const task = 'task' in row ? row.task : undefined
  const block = 'task' in row ? row.block : undefined
  const notes = task?.notes

  return (
    <div className="space-y-3 px-4 pb-4 pt-3 text-sm text-secondary">
      <p>
        <time dateTime={row.start.toISOString()}>
          {dayFormat.format(row.start)}
          {isAllDay(row) && ` · ${t('All day')}`}
          {!isAllDay(row) &&
            ` · ${block ? timeFormat.formatRange(row.start, blockEnd(block)) : timeFormat.format(row.start)}`}
        </time>
        {!isAllDay(row) && <> · {zoneLabel(timeZone, row.start)}</>}
      </p>
      <p>{eventKindLabel(row)}</p>
      {'reminder' in row && <p className="whitespace-pre-wrap break-words">{row.reminder.text}</p>}
      {notes && <p className="whitespace-pre-wrap break-words">{notes}</p>}
      {task && personalTasks?.reserves && !task.completedAt && !task.archivedAt && (
        <TaskTime
          task={task}
          blocks={personalTasks.blocks}
          teamId={teamId}
          userId={userId}
          zone={timeZone}
        />
      )}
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
