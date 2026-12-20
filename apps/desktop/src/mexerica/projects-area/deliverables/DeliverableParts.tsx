import { Copy, TriangleAlert } from 'lucide-react'

import { ARTIFACT_DOCUMENT_TYPE } from '../../../components/agent/artifacts/artifactTypography'
import { MessageResponse } from '../../../components/agent/MessageResponse'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { ContentMinimap } from '../../minimap/ContentMinimap'

import { DeliverableFields } from './DeliverableForm'
import { withoutRepeatedTitle } from './labels'

import type { Deliverable } from './contract'
import type { DeliverableFormDraft } from './draft'
import type { ReactNode } from 'react'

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

export function DeliverableConflict({
  busy,
  myText,
  onReload,
}: {
  busy: boolean
  myText: string | null
  onReload: () => void
}) {
  const copy = () =>
    void navigator.clipboard.writeText(myText ?? '').then(
      () => toast.success(t('Copied')),
      () => toast.error(t('Could not copy')),
    )

  return (
    <div
      role="alert"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-status-warning bg-surface-raised px-4 py-3"
    >
      <TriangleAlert className="size-4 shrink-0 text-status-warning" aria-hidden />
      <p className="min-w-0 flex-1 text-[13px] text-main">
        {myText === null
          ? t('Another person changed this deliverable. Load the new version to continue.')
          : t(
              'Another person changed this deliverable. To continue, load the new version; what you wrote here will be lost.',
            )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {myText && (
          <Button size="sm" variant="ghost" onClick={copy}>
            <Copy className="size-3.5" aria-hidden />
            {t('Copy my text')}
          </Button>
        )}
        <Button size="sm" variant="secondary" disabled={busy} onClick={onReload}>
          {t('Load new version')}
        </Button>
      </div>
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
  const reason = conflict
    ? t('Load the new version to save.')
    : draft.title.trim()
      ? null
      : t('Fill in the title to save')

  return (
    <>
      <DeliverableFields draft={draft} onChange={onChange} disabled={busy} />
      <FormFooter reason={reason}>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={busy || reason !== null} onClick={onSave}>
          {busy ? t('Saving…') : t('Save')}
        </Button>
      </FormFooter>
    </>
  )
}

/** The form's buttons, kept in view at the bottom, with why the main one is off when it is. */
export function FormFooter({ reason, children }: { reason: string | null; children: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-6 mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-line-control/60 bg-main px-6 py-3">
      {reason && <p className="mr-auto text-[12px] text-tertiary">{reason}</p>}
      {children}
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

/** The text of a deliverable, read in place, without repeating the title shown above it. */
export function DeliverableBody({ teamId, item }: { teamId: string; item: Deliverable }) {
  const body = withoutRepeatedTitle(item.content, item.title).trim()

  return (
    <div className="relative -me-6">
      <ContentMinimap content={body} />
      <article className="max-w-[calc(72ch_+_3rem)] pe-12 [&_h1]:!text-[20px]">
        {body ? (
          <MessageResponse className={ARTIFACT_DOCUMENT_TYPE} teamId={teamId} disableRawHtml>
            {body}
          </MessageResponse>
        ) : (
          <p className="text-[13px] text-secondary">{t('This deliverable has no text yet.')}</p>
        )}
      </article>
    </div>
  )
}
