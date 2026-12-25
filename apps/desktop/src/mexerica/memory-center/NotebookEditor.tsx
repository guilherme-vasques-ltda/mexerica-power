// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { kinds } from './contract'
import { Expiry } from './Controls'
import { expiration, localTime } from './dates'

import type { NotebookInput, NotebookItem, NotebookTarget } from './contract'

type Kind = NotebookInput['kind']
export type NotebookDraft = { kind: Kind; text: string; until: string }

export function NotebookEditor({
  label,
  target,
  item,
  draft,
  change,
  restore,
  pending,
  cancel,
  save,
}: {
  label: (kind: Kind) => string
  target: NotebookTarget
  item?: NotebookItem
  /** Held by the list, so it outlives the reads that hide this form. */
  draft?: NotebookDraft
  change: (draft: NotebookDraft) => void
  restore: boolean
  pending: boolean
  cancel: () => void
  save: (input: NotebookInput) => void
}) {
  const channel = target.scope === 'channel'
  const shown = draft ?? {
    kind: item?.kind ?? (channel ? 'decision' : 'note'),
    text: item?.text ?? '',
    until: restore ? '' : localTime(item?.expiresAt ?? null),
  }
  const { kind, text, until } = shown
  const options = kinds.filter((value) => !channel || value !== 'note')
  const expiresAt = expiration(until)

  return (
    <div className="space-y-2 rounded-xl border border-line-control bg-surface-sunken/50 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <AppSelect
          className="min-w-0 grow"
          ariaLabel={t('Entry type')}
          value={kind}
          size="sm"
          options={options.map((value) => ({ value, label: label(value) }))}
          onValueChange={(value) => {
            const next = options.find((option) => option === value)

            if (next) change({ ...shown, kind: next })
          }}
        />
        <Expiry value={until} onChange={(value) => change({ ...shown, until: value })} />
      </div>
      {expiresAt === undefined && (
        <p role="alert" className="text-xs text-status-danger">
          {t('Choose a future date or clear the field.')}
        </p>
      )}
      <textarea
        aria-label={t('Content')}
        value={text}
        onChange={(e) => change({ ...shown, text: e.target.value })}
        maxLength={2000}
        className={`${fieldClass} resize-y py-2`}
        rows={3}
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-secondary">
          {kind === 'deadline'
            ? t('Include the deadline in the text. Validity only controls recall.')
            : `${String(text.length)}/2000`}
        </span>
        <Button variant="ghost" size="sm" disabled={pending} onClick={cancel}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          disabled={pending || !text.trim() || expiresAt === undefined || !options.includes(kind)}
          onClick={() => save({ kind, text: text.trim(), expiresAt })}
        >
          {restore ? t('Save and restore') : t('Save')}
        </Button>
      </div>
    </div>
  )
}
