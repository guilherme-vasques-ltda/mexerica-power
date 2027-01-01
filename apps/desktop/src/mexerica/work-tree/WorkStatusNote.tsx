import { STATUSES, workStatusLabel } from './workStatusView'

import type { WorkStatus } from './workStatus'

export function WorkStatusNote({ status }: { status: WorkStatus }) {
  const { Icon, tone } = STATUSES[status]

  return (
    <span className={`flex max-w-full shrink-0 items-center gap-1 text-[12px] ${tone}`}>
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="min-w-0 break-words">{workStatusLabel(status)}</span>
    </span>
  )
}
