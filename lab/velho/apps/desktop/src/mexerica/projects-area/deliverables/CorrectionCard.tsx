import { Check, RotateCcw } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { seenRevision } from './corrections'
import { commentDateLabel } from './labels'

import type { DeliverableSource } from './contract'
import type { Correction, CorrectionEvent } from './corrections'

function eventLabel({ action, revision }: CorrectionEvent): string {
  const n = String(revision)

  switch (action) {
    case 'opened':
      return t('Reported in version {n}', { n })
    case 'suggested':
      return t('Version {n} suggested', { n })
    case 'confirmed':
      return t('Confirmed in version {n}', { n })
    case 'reopened':
      return t('Reopened in version {n}', { n })
  }
}

/** One problem: what it is, the version that may have fixed it and everything decided about it. */
export function CorrectionCard({
  row,
  shown,
  canReport,
  canConfirm,
  busy,
  nameOf,
  onSee,
  onSuggest,
  onConfirm,
  onReopen,
}: {
  row: Correction
  /** The version whose text is on screen now; null while there is none. */
  shown: number | null
  canReport: boolean
  canConfirm: boolean
  busy: boolean
  nameOf: (source: DeliverableSource) => string
  onSee: (revision: number) => void
  onSuggest: (revision: number) => void
  onConfirm: (revision: number) => void
  onReopen: () => void
}) {
  const open = row.status === 'open'
  const readable = shown !== null && shown >= seenRevision(row) ? shown : null

  return (
    <li className="space-y-2 rounded-xl border border-line-control/60 bg-surface-raised p-3">
      <p className="whitespace-pre-wrap text-[13px] text-main wrap-anywhere">{row.text}</p>
      {open && row.candidate !== null && (
        <button
          type="button"
          className="text-start text-[12px] font-medium text-action-primary underline-offset-2 hover:underline"
          onClick={() => onSee(row.candidate ?? row.openedRevision)}
        >
          {t('Version {n} may have fixed this', { n: String(row.candidate) })}
        </button>
      )}
      <ol className="space-y-0.5 text-[11.5px] text-tertiary">
        {row.history.map((event, index) => (
          <li key={index}>
            {eventLabel(event)} · {nameOf(event.by)} · {commentDateLabel(event.at)}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap justify-end gap-1.5 empty:hidden">
        {open && readable !== null && canReport && !canConfirm && row.candidate !== readable && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => onSuggest(readable)}>
            {t('Suggest version {n}', { n: String(readable) })}
          </Button>
        )}
        {open && readable !== null && canConfirm && (
          <Button size="xs" variant="secondary" disabled={busy} onClick={() => onConfirm(readable)}>
            <Check className="size-3.5" aria-hidden />
            {t('Confirm in version {n}', { n: String(readable) })}
          </Button>
        )}
        {!open && canConfirm && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={onReopen}>
            <RotateCcw className="size-3.5" aria-hidden />
            {t('Reopen')}
          </Button>
        )}
      </div>
    </li>
  )
}
