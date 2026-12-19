import clsx from 'clsx'
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleHelp,
  CircleMinus,
  CircleX,
  Clock3,
} from 'lucide-react'

import { anyStatusLabel, KNOWN_STATUSES } from './labels'

import type { TowerStatus } from './types'

const TONE: Record<TowerStatus, string> = {
  attention: 'text-status-attention',
  working: 'text-status-success',
  waiting: 'text-secondary',
  blocked: 'text-status-danger',
  failed: 'text-status-danger',
  ready: 'text-status-attention',
  done: 'text-status-success',
  unknown: 'text-status-warning',
}

const ICON = {
  attention: CircleAlert,
  working: CircleDot,
  waiting: Clock3,
  blocked: CircleMinus,
  failed: CircleX,
  ready: CircleAlert,
  done: CircleCheck,
  unknown: CircleHelp,
} as const

export function StatusIcon({
  status,
  className,
  labelled = false,
  label,
}: {
  status: string
  className?: string
  /** Names the state for assistive technology where no text says it beside. */
  labelled?: boolean
  /** The state in the person's language when it comes from an outcome rather than the status. */
  label?: string
}) {
  const known = KNOWN_STATUSES.has(status) ? (status as TowerStatus) : undefined
  const Icon = known ? ICON[known] : CircleDashed

  return (
    <Icon
      role={labelled ? 'img' : undefined}
      aria-hidden={labelled ? undefined : true}
      aria-label={labelled ? (label ?? anyStatusLabel(status)) : undefined}
      strokeWidth={2}
      className={clsx('size-3.5 shrink-0', known ? TONE[known] : 'text-tertiary', className)}
    />
  )
}
