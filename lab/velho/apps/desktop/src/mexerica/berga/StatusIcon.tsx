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
  TriangleAlert,
} from 'lucide-react'

import { anyStatusLabel, KNOWN_STATUSES, outcomeTone, statusTone } from './labels'

import type { BergaOutcomeKind, TowerStatus } from './types'

const ICON = {
  attention: CircleAlert,
  working: CircleDot,
  waiting: Clock3,
  blocked: TriangleAlert,
  failed: CircleX,
  ready: Clock3,
  done: CircleCheck,
  unknown: CircleHelp,
} as const

const OUTCOME_ICON = {
  done: CircleCheck,
  blocked: TriangleAlert,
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
  const tone = outcome ? outcomeTone(outcome) : known ? statusTone(known) : 'text-tertiary'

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
