import clsx from 'clsx'
import { CornerDownLeft } from 'lucide-react'

import { t } from '../../i18n'
import { BergaFace } from '../berga/Welcome'

import type { AskBerga } from './askBergaCommand'

function actionText({ pending, needsComputer }: AskBerga) {
  if (pending) return t('Opening…')

  return needsComputer ? t('Connect a computer') : t('Open')
}

/** The first line of ⌘K: takes what was typed to Berga's composer, for the person to send. */
export function AskBergaRow({
  id,
  listId,
  ask,
  selected,
  onSelect,
  onRun,
}: {
  id: string
  listId: string
  ask: AskBerga
  selected: boolean
  onSelect: () => void
  onRun: () => void
}) {
  return (
    <div id={listId} role="listbox" aria-label={t('Ask Berga')} className="px-2 pt-2">
      <div
        id={id}
        role="option"
        aria-selected={selected}
        aria-busy={ask.pending || undefined}
        onMouseMove={onSelect}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onRun}
        className={clsx(
          'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5',
          selected ? 'bg-state-selected' : 'hover:bg-state-hover',
        )}
      >
        <span className="flex size-6 shrink-0 items-center justify-center">
          <BergaFace />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 text-[14px] text-main">{t('Ask Berga')}</span>
            <span dir="auto" className="min-w-0 truncate text-[13px] text-secondary">
              {ask.text}
            </span>
          </span>
          {ask.needsComputer && (
            <span role="status" className="mt-0.5 block text-xs text-status-attention">
              {t('Berga needs a computer')}
            </span>
          )}
        </span>
        {(selected || ask.pending) && (
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-secondary">
            {actionText(ask)}
            {!ask.pending && <CornerDownLeft size={14} />}
          </span>
        )}
      </div>
    </div>
  )
}
