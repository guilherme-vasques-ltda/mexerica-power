import clsx from 'clsx'
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleHelp,
  CircleX,
  Clock3,
  Contrast,
  Forward,
  OctagonAlert,
} from 'lucide-react'

import { anyStatusLabel, KNOWN_STATUSES } from './labels'

import type { BergaOutcomeKind, TowerStatus } from './types'

const TONE: Record<TowerStatus, string> = {
  attention: 'text-status-attention',
  working: 'text-status-success',
  waiting: 'text-secondary',
  blocked: 'text-status-danger',
  failed: 'text-status-danger',
  ready: 'text-status-warning',
  done: 'text-status-success',
  unknown: 'text-status-warning',
}

const ICON = {
  attention: CircleAlert,
  working: CircleDot,
  waiting: Clock3,
  blocked: OctagonAlert,
  failed: CircleX,
  ready: Clock3,
  done: CircleCheck,
  unknown: CircleHelp,
} as const

const OUTCOME_TONE: Record<BergaOutcomeKind, string> = {
  done: 'text-status-success',
  blocked: 'text-status-danger',
  incomplete: 'text-status-warning',
  handoff_needed: 'text-action-primary',
}

const OUTCOME_ICON = {
  done: CircleCheck,
  blocked: OctagonAlert,
  incomplete: Contrast,
  handoff_needed: Forward,
} as const

export function StatusIcon({
  status,
  outcome,
  className,
  labelled = false,
  label,
}: {
  status: string
  outcome?: BergaOutcomeKind
  className?: string
  /** Names the state for assistive technology where no text says it beside. */
  labelled?: boolean
  /** The state in the person's language when it comes from an outcome rather than the status. */
  label?: string
}) {
  const known = KNOWN_STATUSES.has(status) ? (status as TowerStatus) : undefined
  const Icon = outcome ? OUTCOME_ICON[outcome] : known ? ICON[known] : CircleDashed
  const tone = outcome ? OUTCOME_TONE[outcome] : known ? TONE[known] : 'text-tertiary'

  return (
    <Icon
      role={labelled ? 'img' : undefined}
      aria-hidden={labelled ? undefined : true}
      aria-label={labelled ? (label ?? anyStatusLabel(status)) : undefined}
      strokeWidth={2}
      className={clsx('size-3.5 shrink-0', tone, className)}
    />
  )
}
