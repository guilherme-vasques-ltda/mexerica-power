import clsx from 'clsx'
import {
  Bell,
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

/**
 * An automation's run carries its status; a loop check, a reminder or a task, its own mark. The
 * legend passes a bare status.
 */
export function StatusMark(
  props: { row: CalendarEvent } | { status: CalendarOccurrence['status'] },
) {
  if ('row' in props && !isAutomationEvent(props.row)) {
    const { row } = props
    let Kind = isLoopEvent(row) ? Repeat : isReminderEvent(row) ? Bell : ListTodo

    if (isGoogleEvent(row)) Kind = row.google.source === 'feed' ? Link2 : CalendarDays
    if (isOttoEvent(row)) Kind = Send

    return <Kind aria-hidden strokeWidth={2.5} className="size-3 shrink-0 text-secondary" />
  }
  const status = 'row' in props ? props.row.status : props.status
  const Icon = icons[status]

  return (
    Icon && (
      <Icon aria-hidden strokeWidth={2.5} className={clsx('size-3 shrink-0', colors[status])} />
    )
  )
}
