// What the undo did, on the page itself (MEP-1305).
import { CircleCheck, TriangleAlert } from 'lucide-react'

import { t } from '../../../i18n'

import { blockText } from './skipCopy'
import { UndoItems } from './UndoItems'

import type { UndoOutcome } from '../../../../shared/mexerica/turn-undo-screen'

export function UndoResult({ outcome }: { outcome: UndoOutcome }) {
  if (!outcome.ok)
    return (
      <p role="alert" className="mt-4 flex items-center gap-2 text-[13px] text-status-warning">
        <TriangleAlert aria-hidden className="h-4 w-4 shrink-0" />
        {blockText(outcome.block)}
      </p>
    )
  const count = outcome.restored.length

  return (
    <div role="status" className="mt-4">
      <p className="flex items-center gap-2 text-[13px] font-medium text-main">
        <CircleCheck aria-hidden className="h-4 w-4 shrink-0 text-status-success" />
        {count === 1 ? t('1 file is back.') : t('{count} files are back.', { count })}
      </p>
      {outcome.stopped && (
        <p className="mt-1 text-[12.5px] text-secondary">
          {t('A folder changed during the undo, so it stopped.')}
        </p>
      )}
      {outcome.skipped.length > 0 && <UndoItems title={t('Left out')} items={outcome.skipped} />}
    </div>
  )
}
