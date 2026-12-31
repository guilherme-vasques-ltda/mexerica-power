import { clsx } from 'clsx'

import { focusRingClass } from '../../components/agent/summary/ChatSummaryRows'
import { t } from '../../i18n'
import { PART_STATUSES, wordTone } from '../delegation-card/partStatusView'

import type { WorkTreeActions } from './actions'
import type { WorkRow } from './tree'

/** What needs a hand: the question and Reply, or why it failed and Try again. */
export function WorkNeed({
  row,
  tabbable,
  actions,
}: {
  row: WorkRow
  tabbable: boolean
  actions: WorkTreeActions
}) {
  const waiting = row.state === 'waiting'
  const act = waiting ? actions.onReply : actions.canResume(row) && actions.onRetry

  if ((!waiting && row.state !== 'failed') || actions.busy(row)) return null
  const said = (waiting && actions.question(row)) || row.note

  return (
    <span className="flex items-end gap-2 pb-1.5 ps-[50px] pe-1 text-[12px] leading-snug">
      <span
        dir="auto"
        className={clsx(
          'min-w-0 flex-1 break-words pb-0.5 text-start',
          said ? 'line-clamp-3 text-secondary' : wordTone(row.state),
        )}
      >
        {said || PART_STATUSES[row.state].label()}
      </span>
      {act && (
        <button
          type="button"
          tabIndex={tabbable ? 0 : -1}
          onClick={() => act(row)}
          className={`min-h-6 shrink-0 rounded-md bg-state-selected px-2 font-semibold text-link hover:brightness-95 ${focusRingClass}`}
        >
          {waiting ? t('Reply') : t('Try again')}
        </button>
      )}
    </span>
  )
}
