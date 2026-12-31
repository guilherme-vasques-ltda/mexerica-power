import clsx from 'clsx'
import { useId } from 'react'

import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** The notice that sits right above the message box: what happened there and what to do about it. */
export function ComposerNotice({
  icon: Icon,
  tone = 'neutral',
  title,
  children,
  actions,
  announce,
}: {
  icon: LucideIcon
  tone?: 'neutral' | 'warning' | 'error'
  title: ReactNode
  children?: ReactNode
  actions?: ReactNode
  /** Read aloud when it appears: `status` waits its turn, `alert` interrupts. */
  announce?: 'status' | 'alert'
}) {
  const titleId = useId()

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      data-composer-overlay=""
      className={clsx(
        'mb-2 flex flex-wrap gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2',
        children ? 'items-start' : 'items-center',
      )}
    >
      <Icon
        aria-hidden
        className={clsx(
          'h-4 w-4 shrink-0',
          children && 'mt-0.5',
          tone === 'error' && 'text-error',
          tone === 'warning' && 'text-warning',
          tone === 'neutral' && 'text-tertiary',
        )}
        strokeWidth={2}
      />
      <div role={announce} className="min-w-48 flex-1 break-words">
        <div id={titleId} className="text-[12.5px] font-medium text-main">
          {title}
        </div>
        {children && <div className="text-[12px] text-secondary">{children}</div>}
      </div>
      {actions && (
        <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
          {actions}
        </div>
      )}
    </div>
  )
}
