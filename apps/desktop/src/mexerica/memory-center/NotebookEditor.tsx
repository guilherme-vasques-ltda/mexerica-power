// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { kinds } from './contract'
import { Expiry } from './Controls'
import { expiration, localTime } from './dates'

import type { NotebookInput, NotebookItem, NotebookTarget } from './contract'

type Kind = NotebookInput['kind']
export function NotebookEditor({
  label,
  target,
  item,
  restore,
  pending,
  cancel,
  save,
}: {
  label: (kind: Kind) => string
  target: NotebookTarget
  item?: NotebookItem
  restore: boolean
  pending: boolean
  cancel: () => void
  save: (input: NotebookInput) => void
}) {
  const channel = target.scope === 'channel'
  const [kind, setKind] = useState<Kind>(item?.kind ?? (channel ? 'decision' : 'note'))
  const [text, setText] = useState(item?.text ?? '')
  const [until, setUntil] = useState(restore ? '' : localTime(item?.expiresAt ?? null))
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

            if (next) setKind(next)
          }}
        />
        <Expiry value={until} onChange={setUntil} />
      </div>
      {expiresAt === undefined && (
        <p role="alert" className="text-xs text-status-danger">
          {t('Choose a future date or clear the field.')}
        </p>
      )}
      <textarea
        aria-label={t('Content')}
        value={text}
        onChange={(e) => setText(e.target.value)}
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
