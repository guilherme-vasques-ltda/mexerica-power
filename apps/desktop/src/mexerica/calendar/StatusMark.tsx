import clsx from 'clsx'
import {
  Bell,
  CalendarClock,
  CalendarDays,
  Check,
  Link2,
  ListTodo,
  Pause,
  Repeat,
  Send,
  Webhook,
  X,
} from 'lucide-react'

import {
  isAutomationEvent,
  isGoogleEvent,
  isLoopEvent,
  isOttoEvent,
  isReminderEvent,
  isTaskEvent,
} from './calendarData'

import type { CalendarEvent, CalendarOccurrence } from './calendarData'

const icons = { started: Check, missed: X, paused: Pause, webhook: Webhook, scheduled: undefined }
const colors = {
  started: 'text-status-success',
  missed: 'text-status-danger',
  paused: 'text-secondary',
  webhook: 'text-secondary',
  scheduled: '',
}

function RunMark({ status }: { status: CalendarOccurrence['status'] }) {
  const Icon = icons[status]

  return (
    Icon && (
      <Icon aria-hidden strokeWidth={2.5} className={clsx('size-3 shrink-0', colors[status])} />
    )
  )
}

/**
 * An automation's run carries its status; a loop check, a reminder or a task, its own mark. The
 * legend passes a bare status.
 */
export function StatusMark(
  props: { row: CalendarEvent } | { status: CalendarOccurrence['status'] },
) {
  if ('status' in props) return <RunMark status={props.status} />
  const { row } = props

  if (isAutomationEvent(row)) return <RunMark status={row.status} />
  let Kind = isLoopEvent(row) ? Repeat : isReminderEvent(row) ? Bell : ListTodo

  if (isGoogleEvent(row)) Kind = row.google.source === 'feed' ? Link2 : CalendarDays
  if (isOttoEvent(row)) Kind = Send
  if (isTaskEvent(row) && row.block) Kind = row.status === 'done' ? Check : CalendarClock

  return <Kind aria-hidden strokeWidth={2.5} className="size-3 shrink-0 text-secondary" />
}
