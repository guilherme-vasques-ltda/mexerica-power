import { statusLabel } from './labels'

import type { DeliverableStatus } from './contract'

const TONE: Record<DeliverableStatus, string> = {
  todo: 'text-tertiary',
  in_progress: 'text-status-warning',
  done: 'text-status-success',
}

/** A deliverable's status in words, with a dot in its color. */
export function StatusBadge({ status }: { status: DeliverableStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium ${TONE[status]}`}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {statusLabel(status)}
    </span>
  )
}
