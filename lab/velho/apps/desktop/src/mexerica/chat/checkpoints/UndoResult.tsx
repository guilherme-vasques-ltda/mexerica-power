// What the undo did, on the page itself (MEP-1305).
import { CircleCheck } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { closeUndoPage } from './undoPage'
import { UndoItems } from './UndoItems'

import type { UndoOutcome } from '../../../../shared/mexerica/turn-undo-screen'

function doneText(back: number, trashed: number) {
  const lines = [
    back > 0 && (back === 1 ? t('1 file is back.') : t('{count} files are back.', { count: back })),
    trashed > 0 &&
      (trashed === 1
        ? t('1 file went to the Trash.')
        : t('{count} files went to the Trash.', { count: trashed })),
  ]

  return lines.filter(Boolean).join(' ')
}

export function UndoResult({ outcome }: { outcome: Extract<UndoOutcome, { ok: true }> }) {
  const trashed = outcome.restored.filter((item) => item.change === 'created').length
  const back = outcome.restored.length - trashed

  return (
    <div role="status" className="mt-4">
      {outcome.restored.length > 0 && (
        <p className="flex items-center gap-2 text-[13px] font-medium text-main">
          <CircleCheck aria-hidden className="h-4 w-4 shrink-0 text-status-success" />
          {doneText(back, trashed)}
        </p>
      )}
      {outcome.stopped && (
        <p className="mt-1 text-[12.5px] text-secondary">
          {t('A folder changed during the undo, so it stopped.')}
        </p>
      )}
      {outcome.skipped.length > 0 && (
        <UndoItems title={t('Stay as they are')} items={outcome.skipped} />
      )}
      <div className="mt-6 flex justify-end">
        <Button size="sm" onClick={closeUndoPage}>
          {t('Back to the conversation')}
        </Button>
      </div>
    </div>
  )
}
