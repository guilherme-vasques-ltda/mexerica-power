import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { ProjectBridgeError } from '../project-bridge'
import { useTeamConversations } from '../useTeamConversations'

import { createWorkflow, isWorkflowConflict, listWorkflows, saveWorkflowDraft } from './client'
import { CorrectionInstructions } from './CorrectionInstructions'
import { canEditStages, newAgentStep, newApprovalStep, stepText, validDraft } from './draft-steps'
import { DraftApprovalCheck } from './DraftApprovalCheck'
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
  const [name, setName] = useState(() =>
    correctionStageKey && base
      ? t('Copy of {title}', { title: base.name }).slice(0, WORKFLOW_LIMITS.name)
      : (base?.name ?? ''),
  )
  const [sessionId, setSessionId] = useState('')
  const [steps, setSteps] = useState<DraftStep[]>(() => initialSteps ?? [newAgentStep()])
  const [undo, setUndo] = useState<DraftStep[][]>([])
  const [review, setReview] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [example, setExample] = useState('')
  const board = useRef<HTMLDivElement>(null)
  const editing = Boolean(base && !copying)
  const correcting = Boolean(correctionStageKey)
  const fixedConversation = editing || correcting
  const conversations = workflowConversations(
    useTeamConversations(teamId, !fixedConversation),
    projectId,
    userId,
  )
  const selectedSession = fixedConversation ? base?.sessionId : sessionId
  const corrected = steps.find((step) => step.key === correctionStageKey)
  const original = base?.stages.find((step) => step.key === correctionStageKey)
  const needsCorrection =
    correcting &&
    (original?.kind !== 'agent_step' ||
      corrected?.kind !== 'agent_step' ||
      original.instructions.trim() === corrected.instructions.trim())
  const changeSteps = (next: DraftStep[]) => {
    setUndo((history) => [...history.slice(-19), steps])
    setSteps(next)
  }
  const focusBoard = () => board.current?.focus()
  const save = useMutation(
    {
      mutationFn: async () => {
        if (!selectedSession || !validDraft(name, steps) || needsCorrection)
          throw new Error('Incomplete workflow')
        const draft = { name, sessionId: selectedSession, stages: steps, enabled: false }

        if (correcting && base) {
          const list = await listWorkflows(teamId, projectId)
          const current = list.workflows.find((row) => row.id === base.id)

          if (
            !list.library?.canEdit ||
            current?.createdBy !== userId ||
            current.revision !== base.revision
          )
            throw new ProjectBridgeError('Workflow changed', 409, 'conflict')

          return createWorkflow(teamId, projectId, {
            ...draft,
            maxConcurrentRuns: base.maxConcurrentRuns,
            maxAttemptsPerStage: base.maxAttemptsPerStage,
            ...(base.maxTokensPerRun === null ? {} : { maxTokensPerRun: base.maxTokensPerRun }),
          })
        }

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
        if ((editing || correcting) && isWorkflowConflict(error)) {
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
        {!fixedConversation && (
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
        {correcting &&
          base &&
          original?.kind === 'agent_step' &&
          corrected?.kind === 'agent_step' && (
            <CorrectionInstructions
              original={original}
              revised={corrected}
              revision={base.revision}
              onChange={(instructions) =>
                setSteps((current) =>
                  current.map((step) =>
                    step.key === corrected.key ? { ...corrected, instructions } : step,
                  ),
                )
              }
            />
          )}
        {!correcting && (
          <>
            <div ref={board} tabIndex={-1} role="region" aria-label={t('Steps')}>
              <DraftBoard
                steps={steps}
                onChange={changeSteps}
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
            </div>
            <DraftApprovalCheck
              steps={steps}
              onEditSteps={focusBoard}
              onAddApproval={() => {
                changeSteps([...steps, newApprovalStep()])
                focusBoard()
              }}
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
                {editing && base && canEditStages(base.stages) && (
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
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
