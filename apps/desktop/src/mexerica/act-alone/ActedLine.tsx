import { CircleCheck } from 'lucide-react'

import { t } from '../../i18n'

import { useActionUndo } from './queries'
import { UndoAction } from './UndoAction'

import type { ActedLineItem } from './acted'

function sentence({ kind, title, change: { from, to } }: ActedLineItem) {
  return kind === 'rename'
    ? t('Conversation renamed: {from} → {to}', { from, to })
    : t('New face for {name}: {from} → {to}', { name: title, from, to })
}

/** One line for a new name or face a Bot or Berga set without asking, with its undo. */
export function ActedLine({ item }: { item: ActedLineItem }) {
  const undo = useActionUndo(item)

  return (
    <div
      className="flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-secondary"
      role="status"
    >
      <CircleCheck
        aria-hidden
        className="h-3.5 w-3.5 flex-shrink-0 text-status-success"
        strokeWidth={2}
      />
      <span
        className={`min-w-0 [overflow-wrap:anywhere]${undo.state === 'undone' ? ' line-through' : ''}`}
      >
        {sentence(item)}
      </span>
      <UndoAction teamId={item.teamId} kind={item.kind} undo={undo} />
    </div>
  )
}
