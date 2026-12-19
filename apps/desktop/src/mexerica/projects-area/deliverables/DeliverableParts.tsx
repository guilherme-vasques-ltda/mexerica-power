import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { DeliverableFields } from './DeliverableForm'

import type { DeliverableFormDraft } from './draft'

export function DeliverableSkeleton() {
  return (
    <div role="status" className="animate-pulse space-y-4 motion-reduce:animate-none">
      <span className="sr-only">{t('Loading…')}</span>
      <div className="h-3.5 w-24 rounded bg-surface-muted" />
      <div className="h-7 w-2/3 rounded bg-surface-muted" />
      <div className="h-3 w-1/3 rounded bg-surface-muted" />
      <div className="space-y-2 pt-4">
        <div className="h-4 w-full rounded bg-surface-muted" />
        <div className="h-4 w-11/12 rounded bg-surface-muted" />
        <div className="h-4 w-4/5 rounded bg-surface-muted" />
        <div className="h-4 w-1/2 rounded bg-surface-muted" />
      </div>
    </div>
  )
}

export function DeliverableConflict({ busy, onReload }: { busy: boolean; onReload: () => void }) {
  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-status-danger/40 bg-surface-raised px-4 py-3"
    >
      <p className="min-w-0 flex-1 text-[13px] text-main">
        {t('Another person changed this deliverable. Check before saving.')}
      </p>
      <Button size="sm" variant="secondary" disabled={busy} onClick={onReload}>
        {t('Reload')}
      </Button>
    </div>
  )
}

export function UnsavedConfirm({
  kind,
  onKeepEditing,
  onDiscard,
}: {
  kind: 'leave' | 'cancel'
  onKeepEditing: () => void
  onDiscard: () => void
}) {
  return (
    <div role="alert" className="mb-4 rounded-xl border border-line-control bg-surface-raised p-4">
      <p className="text-[13px] font-medium text-main">
        {kind === 'leave' ? t('Leave without saving?') : t('Discard changes?')}
      </p>
      <p className="mt-1 text-[12.5px] text-secondary">
        {t('Your changes to this deliverable will be lost.')}
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={onKeepEditing}>
          {t('Keep editing')}
        </Button>
        <Button size="sm" variant="destructive" onClick={onDiscard}>
          {kind === 'leave' ? t('Leave without saving') : t('Discard changes')}
        </Button>
      </div>
    </div>
  )
}

export function DeliverableEditor({
  draft,
  onChange,
  busy,
  conflict,
  onCancel,
  onSave,
}: {
  draft: DeliverableFormDraft
  onChange: (draft: DeliverableFormDraft) => void
  busy: boolean
  conflict: boolean
  onCancel: () => void
  onSave: () => void
}) {
  return (
    <div className="space-y-5">
      <DeliverableFields draft={draft} onChange={onChange} disabled={busy} />
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-control/60 pt-4">
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={busy || conflict || !draft.title.trim()} onClick={onSave}>
          {busy ? t('Saving…') : t('Save')}
        </Button>
      </div>
    </div>
  )
}

export function DeliverableMissing({ onBack }: { onBack: () => void }) {
  return (
    <div className="space-y-3">
      <p role="alert" className="text-[13px] text-secondary">
        {t(
          'This deliverable is not available. It may have been removed or you may not have access.',
        )}
      </p>
      <Button size="sm" variant="secondary" onClick={onBack}>
        {t('Back to deliverables')}
      </Button>
    </div>
  )
}
