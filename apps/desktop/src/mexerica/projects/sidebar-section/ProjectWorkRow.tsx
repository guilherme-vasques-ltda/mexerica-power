import clsx from 'clsx'

import { STATUSES, workStatusLabel } from '../../work-tree/workStatusView'

import { workStatusOf } from './works'

import type { AreaTask } from '../../projects-area/model'

/** One Trabalho under its project: status icon, title, and the status in words. */
export function ProjectWorkRow({
  task,
  active,
  onOpen,
}: {
  task: AreaTask
  active: boolean
  onOpen: (task: AreaTask) => void
}) {
  const status = workStatusOf(task)
  const { Icon, tone } = STATUSES[status]
  const label = workStatusLabel(status)

  return (
    <button
      type="button"
      aria-current={active ? 'true' : undefined}
      onClick={() => onOpen(task)}
      className={clsx(
        'flex min-h-[42px] w-full items-center gap-2 rounded-lg px-2 py-[3px] text-start outline-none',
        'hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus',
        active && 'bg-state-selected',
      )}
    >
      <Icon
        aria-hidden
        className={clsx(
          'size-4 shrink-0',
          tone,
          status === 'running' && 'motion-safe:animate-spin',
        )}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-tight text-main">{task.title}</span>
        <span
          className={clsx(
            'block truncate text-[11.5px] leading-[1.3]',
            status === 'waiting'
              ? 'font-semibold text-status-attention'
              : status === 'failed'
                ? 'font-semibold text-status-danger'
                : 'text-secondary',
          )}
        >
          {label}
        </span>
      </span>
    </button>
  )
}
