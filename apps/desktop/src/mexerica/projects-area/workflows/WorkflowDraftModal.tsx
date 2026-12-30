import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { useTeamConversations } from '../useTeamConversations'

import { createWorkflow, isWorkflowConflict, saveWorkflowDraft } from './client'
import { canEditStages, newAgentStep, stepText, validDraft } from './draft-steps'
import { DraftBoard } from './DraftBoard'
import { notifyWorkflowError } from './errors'
import { WORKFLOW_LIMITS } from './model'
import { refreshWorkflows, workflowConversations } from './queries'

import type { DraftStep } from './draft-steps'
import type { Workflow } from './model'

type Props = {
  teamId: string
  projectId: string
  userId: string
  source?: Workflow
  copying?: boolean
  correctionStageKey?: string
  initialSteps?: DraftStep[]
  onClose: () => void
}

function ReviewedSteps({ steps }: { steps: DraftStep[] }) {
  return (
    <ol className="list-decimal space-y-2 ps-5">
      {steps.map((row) => (
        <li key={row.key}>
          <strong>{row.title}</strong>
          <p className="whitespace-pre-wrap break-words">{stepText(row)}</p>
        </li>
      ))}
    </ol>
  )
}

export function WorkflowDraftModal({
  teamId,
  projectId,
  userId,
  copying,
  correctionStageKey,
  source,
  initialSteps,
  onClose,
}: Props) {
  const [base] = useState(source)
  const [name, setName] = useState(base?.name ?? '')
  const [sessionId, setSessionId] = useState(() =>
    correctionStageKey ? (source?.sessionId ?? '') : '',
  )
  const [steps, setSteps] = useState<DraftStep[]>(() => initialSteps ?? [newAgentStep()])
  const [undo, setUndo] = useState<DraftStep[][]>([])
  const [review, setReview] = useState(Boolean(correctionStageKey))
  const [conflict, setConflict] = useState(false)
  const [example, setExample] = useState('')
  const editing = Boolean(base && !copying)
  const conversations = workflowConversations(
    useTeamConversations(teamId, !editing),
    projectId,
    userId,
  )
  const selectedSession = editing ? base?.sessionId : sessionId
  const corrected = steps.find((step) => step.key === correctionStageKey)
  const original = base?.stages.find((step) => step.key === correctionStageKey)
  const needsCorrection =
    Boolean(correctionStageKey) &&
    (original?.kind !== 'agent_step' ||
      corrected?.kind !== 'agent_step' ||
      original.instructions.trim() === corrected.instructions.trim())
  const save = useMutation(
    {
      mutationFn: async () => {
        if (!selectedSession || !validDraft(name, steps) || needsCorrection)
          throw new Error('Incomplete workflow')
        const draft = { name, sessionId: selectedSession, stages: steps, enabled: false }

        return editing && base
          ? saveWorkflowDraft(teamId, projectId, base.id, base.revision, draft)
          : createWorkflow(teamId, projectId, draft)
      },
      onSuccess: async () => {
        await refreshWorkflows(teamId, userId, projectId)
        toast.success(editing ? t('Draft saved') : t('Workflow created'))
        onClose()
      },
      onError: (error: unknown) => {
        if (editing && isWorkflowConflict(error)) {
          setConflict(true)
          toast.error(t('This workflow changed. Reopen it to edit the current version.'))
          void refreshWorkflows(teamId, userId, projectId)
        } else notifyWorkflowError(error, t('Could not change the workflow'))
      },
    },
    queryClient,
  )

  return (
    <Modal
      open
      title={
        correctionStageKey
          ? t('Review correction')
          : editing
            ? t('Edit workflow')
            : t('New workflow')
      }
      description={t('Saving keeps this workflow off.')}
      width={640}
      closeOnBackdrop={false}
      onClose={save.isPending ? undefined : onClose}
      footer={
        <ModalFooter>
          <Button size="sm" variant="ghost" disabled={save.isPending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={
              !selectedSession ||
              !validDraft(name, steps) ||
              needsCorrection ||
              conflict ||
              save.isPending
            }
            onClick={() => save.mutate()}
          >
            {save.isPending ? t('Saving…') : t('Save draft')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-3 text-[13px] text-secondary">
        <label className="block">
          {t('Workflow name')}
          <input
            className={`${fieldClass} h-9 w-full px-3`}
            maxLength={WORKFLOW_LIMITS.name}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {!editing && (
          <AppSelect
            value={sessionId}
            onValueChange={setSessionId}
            ariaLabel={t('Bot conversation')}
            placeholder={t('Choose a Bot')}
            options={conversations.map((row) => ({
              value: row.sessionId,
              label: row.title || t('Untitled chat'),
            }))}
          />
        )}
        {correctionStageKey && original?.kind === 'agent_step' && (
          <p>
            {t('Update the instructions for {step} to save a draft.', { step: original.title })}
          </p>
        )}
        <DraftBoard
          steps={steps}
          onChange={(next) => {
            setUndo((history) => [...history.slice(-19), steps])
            setSteps(next)
          }}
          onUndo={
            undo.length
              ? () => {
                  const previous = undo.at(-1)

                  if (previous) setSteps(previous)
                  setUndo(undo.slice(0, -1))
                }
              : undefined
          }
        />
        <Button
          size="sm"
          variant="secondary"
          aria-expanded={review}
          onClick={() => setReview(!review)}
        >
          {t('Review changes')}
        </Button>
        {review && (
          <>
            {(editing || correctionStageKey) && base && canEditStages(base.stages) && (
              <>
                <p className="font-medium">
                  {t('Before')} · {base.name}
                </p>
                <ReviewedSteps steps={base.stages} />
              </>
            )}
            <p className="font-medium">
              {t('After')} · {name}
            </p>
            <ReviewedSteps steps={steps} />
            <label className="block">
              {t('Example')}
              <textarea
                maxLength={WORKFLOW_LIMITS.input}
                className={`${fieldClass} min-h-16 w-full p-2`}
                value={example}
                onChange={(event) => setExample(event.target.value)}
              />
            </label>
            {example.trim() && <p>{t('Preview only. No steps run.')}</p>}
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
