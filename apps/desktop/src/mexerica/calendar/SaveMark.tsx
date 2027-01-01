import clsx from 'clsx'
import { CircleAlert, CircleHelp, Citrus, RefreshCw } from 'lucide-react'

import { saveLabel } from './saveLabel'

import type { SaveMarkOf } from './savingState'

const ICONS = {
  saving: [Citrus, 'text-action-primary motion-safe:animate-spin'],
  checking: [Citrus, 'text-action-primary motion-safe:animate-spin'],
  refused: [CircleAlert, 'text-status-danger'],
  unconfirmed: [CircleHelp, 'text-status-warning'],
  changed: [RefreshCw, 'text-status-warning'],
} as const

/** The sign of a change on its way or not confirmed; `text` also writes it where there is room. */
export function SaveMark({ save, text = false }: { save: SaveMarkOf; text?: boolean }) {
  const [Icon, color] = ICONS[save.phase]
  const label = saveLabel(save)

  return (
    <span className="flex min-w-0 shrink-0 items-center gap-1">
      <Icon role="img" aria-label={label} className={clsx('size-3 shrink-0', color)} />
      {text && (
        <span aria-hidden className="truncate text-secondary">
          {label}
        </span>
      )}
    </span>
  )
}
