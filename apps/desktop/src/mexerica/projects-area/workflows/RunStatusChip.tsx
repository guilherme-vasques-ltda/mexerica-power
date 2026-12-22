import clsx from 'clsx'

import { RUN_STATUS_TONE, runStatusLabel } from './labels'

import type { WorkflowRunStatus } from './contract'

/** A run's status in words, with a dot in its color. */
export function RunStatusChip({ status, label }: { status: WorkflowRunStatus; label?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium',
        RUN_STATUS_TONE[status],
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {label ?? runStatusLabel(status)}
    </span>
  )
}
