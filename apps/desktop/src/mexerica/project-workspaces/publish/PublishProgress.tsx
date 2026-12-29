// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Check, Circle, CircleAlert, Loader2 } from 'lucide-react'

import { LABELS, STATES, STEPS } from './publish-progress-text.ts'

import type { StepState } from './publish-progress-text.ts'
import type { WorktreePublishStep } from '../contract.ts'

const ICONS = {
  pending: Circle,
  active: Loader2,
  done: Check,
  stopped: CircleAlert,
}
const COLORS: Record<StepState, string> = {
  pending: 'text-tertiary',
  active: 'text-action-primary',
  done: 'text-status-success',
  stopped: 'text-status-danger',
}

export function PublishProgress({ states }: { states: Record<WorktreePublishStep, StepState> }) {
  return (
    <ol className="flex flex-col gap-2" aria-live="polite">
      {STEPS.map((step) => {
        const state = states[step]
        const Icon = ICONS[state]
        const color = COLORS[state]

        return (
          <li key={step} className="flex items-center gap-2">
            <Icon
              aria-hidden
              className={clsx(
                'size-4 shrink-0',
                color,
                state === 'active' && 'animate-spin motion-reduce:animate-none',
              )}
            />
            <span className="font-medium text-primary">{LABELS[step]()}</span>
            <span className={clsx('text-[12px]', color)}>{STATES[state]()}</span>
          </li>
        )
      })}
    </ol>
  )
}
