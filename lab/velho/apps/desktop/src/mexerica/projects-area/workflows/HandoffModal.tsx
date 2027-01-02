import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { LoadFailed } from '../../../views/settings/shared'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { useTeamConversations } from '../useTeamConversations'

import { GUIDANCE_LIMIT } from './contract'
import { HandoffPreview } from './HandoffPreview'
import { handoffPreviewQuery, workflowConversations } from './queries'
import { RepeatCheck } from './RepeatCheck'

import type { Workflow, WorkflowRun } from './contract'

/** The conversation that has the current step now, when this person may know which. */
function currentConversation(workflow: Workflow, run: WorkflowRun, stageKey: string) {
  const handed = run.stepBots?.find((row) => row.stageKey === stageKey)

  return handed ? handed.sessionId : workflow.sessionId
}

/** Hands a failed step to another of the person's own Bot conversations in this project. */
export function HandoffModal({
  teamId,
  userId,
  projectId,
  workflow,
  run,
  stageKey,
  previewVersion,
  requireCheck,
  initialGuidance,
  sending,
  onSend,
  onClose,
}: {
  teamId: string
  userId: string
  projectId: string
  workflow: Workflow
  run: WorkflowRun
  stageKey: string
  previewVersion: number | undefined
  requireCheck: boolean
  initialGuidance: string
  sending: boolean
  onSend: (sessionId: string, guidance: string) => void
  onClose: () => void
}) {
  const guidanceId = useId()
  const [chosenId, setChosenId] = useState('')
  const [checked, setChecked] = useState(false)
  const [guidance, setGuidance] = useState(initialGuidance)
  const words = guidance.trim()
  const [previewGuidance, setPreviewGuidance] = useState(words)
  const sessions = useTeamConversations(teamId, true)
  const current = currentConversation(workflow, run, stageKey)
  const others = workflowConversations(sessions, projectId, userId).filter(
    (row) => row.sessionId !== current,
  )
  const stage = workflow.stages.find((row) => row.key === stageKey)
  const instructions = stage?.kind === 'agent_step' ? stage.instructions : ''
  const sessionId = others.some((row) => row.sessionId === chosenId) ? chosenId : ''
  const needsPreview = previewVersion !== undefined
  const previewMatches = words === previewGuidance

  useEffect(() => {
    if (!needsPreview || previewMatches) return
    const timer = setTimeout(() => setPreviewGuidance(words), 250)

    return () => clearTimeout(timer)
  }, [needsPreview, previewMatches, words])

  const preview = useQuery(
    {
      ...handoffPreviewQuery(teamId, userId, projectId, run.id, {
        version: previewVersion ?? 0,
        sessionId,
        ...(previewGuidance ? { guidance: previewGuidance } : {}),
      }),
      enabled: needsPreview && !!sessionId && previewMatches,
    },
    queryClient,
  )
  const ready = previewMatches && preview.isSuccess && !preview.isFetching

  return (
    <Modal
      open
      onClose={sending ? undefined : onClose}
      title={t('Hand to another Bot')}
      description={t(
        'Only “{step}” goes to that Bot. The next steps go back to the Bot of this workflow.',
        { step: stage?.title ?? '' },
      )}
      width={480}
      closeOnBackdrop={false}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="sm" disabled={sending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={
              !sessionId || (needsPreview && !ready) || (requireCheck && !checked) || sending
            }
            onClick={() => onSend(sessionId, words)}
          >
            {t('Hand over')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-4 text-[12.5px]">
        {sessions === undefined && (
          <p role="status" className="text-secondary">
            {t('Loading…')}
          </p>
        )}
        {sessions !== undefined && others.length === 0 && (
          <p role="status" className="text-secondary">
            {t('You have no other Bot conversation in this project. Open one and come back.')}
          </p>
        )}
        {others.length > 0 && (
          <>
            <div className="space-y-1">
              <span className="block text-secondary">{t('Bot conversation')}</span>
              <AppSelect
                value={sessionId}
                onValueChange={(id) => {
                  setChosenId(id)
                  setChecked(false)
                }}
                options={others.map((row) => ({
                  value: row.sessionId,
                  label: row.title || t('Untitled chat'),
                }))}
                placeholder={t('Choose a Bot')}
                ariaLabel={t('Bot conversation')}
                disabled={sending}
              />
            </div>
            {instructions && (
              <div className="space-y-1">
                <p className="text-secondary">{t('Instructions')}</p>
                <p
                  dir="auto"
                  className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-main"
                >
                  {instructions}
                </p>
              </div>
            )}
            <div className="space-y-1">
              <label htmlFor={guidanceId} className="block text-secondary">
                {t('Guidance for the Bot (optional)')}
              </label>
              <textarea
                id={guidanceId}
                dir={guidance ? 'auto' : undefined}
                rows={2}
                maxLength={GUIDANCE_LIMIT}
                value={guidance}
                disabled={sending}
                placeholder={t('For example: do only the first part')}
                onChange={(event) => setGuidance(event.target.value)}
                className={`${fieldClass} block resize-y py-1.5`}
              />
            </div>
            <p className="text-[12px] text-tertiary">
              {t(
                'The request and previous result may be shortened. Add any missing instructions to the guidance.',
              )}
            </p>
            {sessionId && needsPreview && (
              <div aria-live="polite">
                {ready ? (
                  <HandoffPreview preview={preview.data} />
                ) : previewMatches && preview.isError && !preview.isFetching ? (
                  <LoadFailed
                    message={t('Could not load the handoff preview.')}
                    onRetry={() => void preview.refetch()}
                  />
                ) : (
                  <p role="status" className="text-secondary">
                    {t('Loading…')}
                  </p>
                )}
              </div>
            )}
            {!needsPreview && (
              <p className="text-[12px] text-tertiary">
                {t('This server cannot show a handoff preview.')}
              </p>
            )}
            <p className="text-[12px] text-tertiary">
              {t('Everyone who sees this project can read what the Agent reports.')}
            </p>
            {requireCheck && sessionId && (
              <RepeatCheck checked={checked} disabled={sending} onChange={setChecked} />
            )}
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
