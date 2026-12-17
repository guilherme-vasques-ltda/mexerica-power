import clsx from 'clsx'
import { Check, Pause, Repeat, Webhook, X } from 'lucide-react'

import type { CalendarEvent } from './calendarData'

const icons = { started: Check, missed: X, paused: Pause, webhook: Webhook, scheduled: undefined }
const colors = {
  started: 'text-status-success',
  missed: 'text-status-danger',
  paused: 'text-secondary',
  webhook: 'text-secondary',
  scheduled: '',
}

/** A loop's check carries the loop mark; an automation's run, its status. */
export function StatusMark({ status, loop }: { status: CalendarEvent['status']; loop?: boolean }) {
  const Icon = loop ? Repeat : icons[status]

  return (
    Icon && (
      <Icon
        aria-hidden
        strokeWidth={2.5}
        className={clsx('size-3 shrink-0', loop ? 'text-secondary' : colors[status])}
      />
    )
  )
}
