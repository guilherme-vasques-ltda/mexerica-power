import clsx from 'clsx'
import { Check, Pause, Webhook, X } from 'lucide-react'

import type { CalendarOccurrence } from './calendarData'

const icons = { started: Check, missed: X, paused: Pause, webhook: Webhook, scheduled: undefined }
const colors = {
  started: 'text-status-success',
  missed: 'text-status-danger',
  paused: 'text-secondary',
  webhook: 'text-secondary',
  scheduled: '',
}

export function StatusMark({ status }: { status: CalendarOccurrence['status'] }) {
  const Icon = icons[status]

  return (
    Icon && (
      <Icon aria-hidden strokeWidth={2.5} className={clsx('size-3 shrink-0', colors[status])} />
    )
  )
}
