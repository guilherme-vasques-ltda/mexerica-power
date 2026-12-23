import { CircleCheck } from 'lucide-react'

import type { ReactNode } from 'react'

/** What was done, struck through once undone, and what can still be done about it. */
export function DoneLine({
  text,
  undone,
  children,
}: {
  text: ReactNode
  undone: boolean
  children: ReactNode
}) {
  return (
    <div
      className="flex min-w-0 max-w-full items-start gap-1.5 text-[12.5px] text-secondary"
      role="status"
    >
      <CircleCheck
        aria-hidden
        className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-status-success"
        strokeWidth={2}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`min-w-0 [overflow-wrap:anywhere]${undone ? ' line-through' : ''}`}>
          {text}
        </span>
        {children}
      </div>
    </div>
  )
}
