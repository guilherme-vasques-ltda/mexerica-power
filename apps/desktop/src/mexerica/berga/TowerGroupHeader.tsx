import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'

import type { ReactNode } from 'react'

export function GroupHeader({
  label,
  count,
  open,
  onToggle,
  icon,
  controls,
  onPanel = false,
}: {
  label: string
  count: number
  open: boolean
  onToggle: () => void
  icon: ReactNode
  controls: string
  onPanel?: boolean
}) {
  return (
    <h2 className={clsx('sticky top-0 z-[1]', onPanel ? 'bg-surface-panel' : 'bg-surface-sheet')}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={controls}
        onClick={onToggle}
        className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md bg-surface-sunken/70 px-2 text-left text-[12.5px] font-semibold text-primary outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        {open ? (
          <ChevronDown aria-hidden className="size-3.5 text-tertiary" />
        ) : (
          <ChevronRight aria-hidden className="size-3.5 text-tertiary" />
        )}
        {icon}
        <span className="min-w-0 truncate">{label}</span>
        <span className="rounded px-1 text-[11px] font-medium tabular-nums text-secondary">
          {count}
        </span>
      </button>
    </h2>
  )
}
