import { useRef, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { t } from '../../../i18n'
import { BergaError } from '../client'

import { CouncilDraftFields, CouncilDraftSummary } from './CouncilDraftFields'
import { councilRevision, normalizeCouncilDraft, validCouncilDraft } from './model'
import { useCouncilWrite } from './queries'

import type {
  CouncilBudget,
  CouncilDraft,
  CouncilPreview,
  CouncilRequest,
  CouncilScope,
} from '../../../../shared/mexerica/council'

export function CouncilBudgetText({ budget }: { budget: CouncilBudget }) {
  return (
    <p className="text-[12px] text-secondary">
      {t('Up to {calls} analyses within {minutes} min. Cost unavailable.', {
        calls: budget.maxCalls,
        minutes: Math.ceil(budget.durationMs / 60_000),
      })}
    </p>
  )
}

const warnings = {
  disabled: () => t('Council is off.'),
  second_opinion_unavailable: () => t('Second opinion unavailable'),
  isolation_unavailable: () => t('Council is unavailable because separate reviews cannot run.'),
}

function Participants({
  preview,
  selected,
  onChange,
  busy,
}: {
  preview: CouncilPreview
  selected: string[]
  onChange: (ids: string[]) => void
  busy: boolean
}) {
  const shared = preview.participants.filter(({ botId }) => selected.includes(botId))

  return (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-2 text-[13px] font-medium">{t('Choose two Agent perspectives')}</legend>
      {preview.participants.map(({ botId, name, model, summary }) => (
        <label key={botId} className="flex items-start gap-2 text-[13px]">
          <Checkbox
            checked={selected.includes(botId)}
            disabled={busy || (selected.length >= 2 && !selected.includes(botId))}
            className="mt-0.5"
            onCheckedChange={(checked) =>
              onChange(checked ? [...selected, botId] : selected.filter((id) => id !== botId))
            }
          />
          <span className="min-w-0 wrap-anywhere">
            <span className="block font-medium">
              {name} · {model}
            </span>
            {summary && <span className="block text-[12px] text-secondary">{summary}</span>}
          </span>
        </label>
      ))}
      {shared.length === 2 && shared[0].model === shared[1].model && (
        <p className="text-secondary">{t('The two independent reviews use the same model.')}</p>
      )}
    </fieldset>
  )
}

function eligibleSelection(preview?: CouncilPreview) {
  return (
    preview?.selectedParticipantIds.filter((id) =>
      preview.participants.some(({ botId }) => botId === id),
    ) ?? []
  )
}

export function CouncilPreviewDialog({
  scope,
  draft,
  initialPreview,
  revision,
  onDraft,
  onClose,
  onConfirmed,
  onSimpleAnswer,
}: {
  scope: CouncilScope
  draft: CouncilDraft
  initialPreview?: CouncilPreview
  revision?: Pick<CouncilRequest, 'id' | 'version'>
  onDraft: (draft: CouncilDraft) => void
  onClose: () => void
  onConfirmed: (request: CouncilRequest) => void
  onSimpleAnswer?: (draft: CouncilDraft) => void
}) {
  const review = useCouncilWrite<CouncilPreview>(scope)
  const confirm = useCouncilWrite<CouncilRequest>(scope)
  const [preview, setPreview] = useState(initialPreview)
  const [selected, setSelected] = useState(() => eligibleSelection(initialPreview))
  const [needsPreview, setNeedsPreview] = useState(false)
  const locked = useRef(false)
  const busy = review.isPending || confirm.isPending
  const editable = !preview
  const blocked = preview?.reason && warnings[preview.reason]()
  const canChoose =
    !preview?.canStart &&
    preview?.reason === 'second_opinion_unavailable' &&
    preview.participants.length >= 2
  const canSelect = preview?.canStart === true || canChoose

  const matchesPreview =
    selected.length === 2 &&
    selected.every((id, index) => id === preview?.selectedParticipantIds[index])
  const ready =
    preview?.canStart && Boolean(preview.previewToken) && matchesPreview && !needsPreview

  function advance(next: CouncilDraft) {
    if (locked.current) return
    locked.current = true

    review.mutate(
      { action: 'preview', draft: normalizeCouncilDraft(next) },
      {
        onSuccess: (answer) => {
          onDraft(answer.draft)
          setPreview(answer)
          setSelected(eligibleSelection(answer))
          setNeedsPreview(false)
        },
        onSettled: () => {
          locked.current = false
        },
      },
    )
  }

  function accept() {
    if (!preview?.previewToken || !ready || locked.current) return
    locked.current = true
    const approved = { ...preview.draft, participantIds: selected }

    confirm.mutate(
      revision
        ? {
            action: 'revise',
            ...revision,
            draft: councilRevision(approved),
            previewToken: preview.previewToken,
          }
        : { action: 'start', draft: approved, previewToken: preview.previewToken },
      {
        onSuccess: onConfirmed,
        onError: (error) => {
          if (error instanceof BergaError && error.code === 'council_changed') setNeedsPreview(true)
        },
        onSettled: () => {
          locked.current = false
        },
      },
    )
  }

  return (
    <Modal
      open
      width={510}
      onClose={busy ? undefined : onClose}
      closeOnBackdrop={false}
      scrollResetKey={editable ? 'edit' : 'confirm'}
      title={editable ? t('Ask for advice') : t('Review what will be sent')}
      description={
        editable
          ? t('Describe the choice and include the facts for the reviews.')
          : t(
              'Council reviews use the selected perspectives and the material below. Your conversation, files, and connected accounts stay private.',
            )
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-4 py-3">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          {editable ? (
            <Button
              size="sm"
              disabled={busy || !validCouncilDraft(draft)}
              onClick={() => advance(draft)}
            >
              {review.isPending ? t('Loading…') : t('Preview')}
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  onDraft({
                    ...draft,
                    participantIds: selected.length === 2 ? selected : undefined,
                  })
                  setPreview(undefined)
                }}
              >
                {t('Edit')}
              </Button>
              {onSimpleAnswer && !canSelect && (
                <Button size="sm" disabled={busy} onClick={() => onSimpleAnswer(preview.draft)}>
                  {t('Ask Berga instead')}
                </Button>
              )}
              {canSelect && !ready && (
                <Button
                  size="sm"
                  disabled={busy || selected.length !== 2}
                  onClick={() => advance({ ...preview.draft, participantIds: selected })}
                >
                  {review.isPending ? t('Loading…') : t('Preview')}
                </Button>
              )}
              {ready && (
                <Button size="sm" disabled={busy} onClick={accept}>
                  {confirm.isPending
                    ? t('Starting…')
                    : revision
                      ? t('Confirm new round')
                      : t('Start Council')}
                </Button>
              )}
            </>
          )}
        </div>
      }
    >
      <div className="flex min-w-0 flex-col gap-4 p-4 text-[13px]">
        {editable ? (
          <CouncilDraftFields draft={draft} onChange={onDraft} />
        ) : (
          <>
            {blocked && !canChoose && (
              <p className="font-medium" role="status">
                {blocked}
              </p>
            )}
            <CouncilBudgetText budget={preview.budget} />
            <CouncilDraftSummary draft={preview.draft} />
            <Participants
              preview={preview}
              selected={selected}
              onChange={setSelected}
              busy={busy}
            />
          </>
        )}
      </div>
    </Modal>
  )
}
