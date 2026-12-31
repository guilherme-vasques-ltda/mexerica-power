import { STATUSES, workStatusLabel } from './workStatusView'

import type { WorkStatus } from './workStatus'

export function WorkStatusNote({ status }: { status: WorkStatus }) {
  const { Icon, tone } = STATUSES[status]

  return (
    <span className={`flex shrink-0 items-center gap-1 text-[12px] ${tone}`}>
      <Icon aria-hidden className="size-3" />
      {workStatusLabel(status)}
    </span>
  )
}
