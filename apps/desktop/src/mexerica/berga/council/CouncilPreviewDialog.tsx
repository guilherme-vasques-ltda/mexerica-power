import { useRef, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { t } from '../../../i18n'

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
}: {
  preview: CouncilPreview
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  const shared = preview.participants.filter(({ botId }) => selected.includes(botId))

  return (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-2 text-[13px] font-medium">{t('Choose two Agents')}</legend>
      {preview.participants.map(({ botId, name, model, summary }) => (
        <label key={botId} className="flex items-start gap-2 text-[13px]">
          <Checkbox
            checked={selected.includes(botId)}
            disabled={selected.length >= 2 && !selected.includes(botId)}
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
        <p className="text-secondary">{t('Both Agents use the same model.')}</p>
      )}
    </fieldset>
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
  const [selected, setSelected] = useState(initialPreview?.selectedParticipantIds ?? [])
  const locked = useRef(false)
  const busy = review.isPending || confirm.isPending
  const editable = !preview
  const blocked = preview?.reason && warnings[preview.reason]()
  const canChoose =
    !preview?.canStart &&
    preview?.reason === 'second_opinion_unavailable' &&
    preview.participants.length >= 2
  const canSelect = Boolean(preview?.canStart || canChoose)

  function advance() {
    if (locked.current) return
    locked.current = true

    review.mutate(
      { action: 'preview', draft: normalizeCouncilDraft(draft) },
      {
        onSuccess: (answer) => {
          onDraft(answer.draft)
          setPreview(answer)
          setSelected(answer.selectedParticipantIds)
        },
        onSettled: () => {
          locked.current = false
        },
      },
    )
  }

  function accept() {
    if (!preview || !canSelect || selected.length !== 2 || locked.current) return
    locked.current = true
    const approved = { ...preview.draft, participantIds: selected }

    confirm.mutate(
      revision
        ? { action: 'revise', ...revision, draft: councilRevision(approved) }
        : { action: 'start', draft: approved },
      {
        onSuccess: onConfirmed,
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
          ? t('Describe the choice and include the facts each Agent may use.')
          : t(
              'Only this material goes to the Agents. Your conversation, files, and connected accounts stay private.',
            )
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-4 py-3">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          {editable ? (
            <Button size="sm" disabled={busy || !validCouncilDraft(draft)} onClick={advance}>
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
              {canSelect && (
                <Button size="sm" disabled={busy || selected.length !== 2} onClick={accept}>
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
            <Participants preview={preview} selected={selected} onChange={setSelected} />
          </>
        )}
      </div>
    </Modal>
  )
}
