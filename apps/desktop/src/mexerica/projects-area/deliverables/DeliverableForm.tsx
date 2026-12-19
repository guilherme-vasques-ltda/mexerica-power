import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { DELIVERABLE_KINDS, DELIVERABLE_LIMITS, DELIVERABLE_STATUSES } from './contract'
import { kindLabel, statusLabel } from './labels'

import type { DeliverableKind, DeliverableStatus } from './contract'
import type { DeliverableFormDraft } from './draft'

const kindOptions = DELIVERABLE_KINDS.map((kind) => ({ value: kind, label: kindLabel(kind) }))
const statusOptions = DELIVERABLE_STATUSES.map((status) => ({
  value: status,
  label: statusLabel(status),
}))

export function DeliverableFields({
  draft,
  onChange,
  disabled,
}: {
  draft: DeliverableFormDraft
  onChange: (next: DeliverableFormDraft) => void
  disabled?: boolean
}) {
  const change = (patch: Partial<DeliverableFormDraft>) => onChange({ ...draft, ...patch })

  return (
    <div className="space-y-4 text-[13px] text-main">
      <label className="block space-y-1">
        <span>{t('Title')}</span>
        <input
          aria-label={t('Title')}
          className={`${fieldClass} h-9 w-full px-3`}
          maxLength={DELIVERABLE_LIMITS.title}
          value={draft.title}
          disabled={disabled}
          onChange={(event) => change({ title: event.target.value })}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <span>{t('Type')}</span>
          <AppSelect
            size="sm"
            value={draft.kind}
            ariaLabel={t('Type')}
            options={kindOptions}
            disabled={disabled}
            onValueChange={(value) => change({ kind: value as DeliverableKind })}
          />
        </div>
        <div className="space-y-1">
          <span>{t('Status')}</span>
          <AppSelect
            size="sm"
            value={draft.status}
            ariaLabel={t('Status')}
            options={statusOptions}
            disabled={disabled}
            onValueChange={(value) => change({ status: value as DeliverableStatus })}
          />
        </div>
      </div>
      <label className="block space-y-1">
        <span>{t('Folder')}</span>
        <input
          aria-label={t('Folder')}
          className={`${fieldClass} h-9 w-full px-3`}
          placeholder={t('For example: documents/version-1')}
          value={draft.folder}
          disabled={disabled}
          onChange={(event) => change({ folder: event.target.value })}
        />
        <span className="block text-[12px] text-tertiary">
          {t('Up to three levels, separated by /.')}
        </span>
      </label>
      {draft.kind === 'file' && (
        <label className="block space-y-1">
          <span>{t('Link')}</span>
          <input
            aria-label={t('Link')}
            type="url"
            className={`${fieldClass} h-9 w-full px-3`}
            placeholder="https://…"
            value={draft.link}
            disabled={disabled}
            onChange={(event) => change({ link: event.target.value })}
          />
        </label>
      )}
      <label className="block space-y-1">
        <span>{t('Text')}</span>
        <textarea
          aria-label={t('Text')}
          rows={14}
          className={`${fieldClass} min-h-[220px] w-full resize-y px-3 py-2.5 leading-relaxed`}
          value={draft.content}
          disabled={disabled}
          onChange={(event) => change({ content: event.target.value })}
        />
        <span className="block text-[12px] text-tertiary">
          {t('Write the deliverable text here.')}
        </span>
      </label>
    </div>
  )
}
