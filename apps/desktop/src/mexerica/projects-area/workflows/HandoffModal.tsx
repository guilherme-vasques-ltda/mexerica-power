import { useId, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Checkbox } from '../../../components/ui/checkbox'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { useTeamConversations } from '../useTeamConversations'

import { GUIDANCE_LIMIT } from './contract'
import { workflowConversations } from './queries'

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
  initialGuidance,
  sending,
  requireCheck,
  onSend,
  onClose,
}: {
  teamId: string
  userId: string
  projectId: string
  workflow: Workflow
  run: WorkflowRun
  stageKey: string
  initialGuidance: string
  sending: boolean
  requireCheck: boolean
  onSend: (sessionId: string, guidance: string) => void
  onClose: () => void
}) {
  const guidanceId = useId()
  const [chosenId, setChosenId] = useState('')
  const [checked, setChecked] = useState(false)
  const [guidance, setGuidance] = useState(initialGuidance)
  const sessions = useTeamConversations(teamId, true)
  const current = currentConversation(workflow, run, stageKey)
  const others = workflowConversations(sessions, projectId, userId).filter(
    (row) => row.sessionId !== current,
  )
  const stage = workflow.stages.find((row) => row.key === stageKey)
  const instructions = stage?.kind === 'agent_step' ? stage.instructions : ''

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
            disabled={!chosenId || sending || (requireCheck && !checked)}
            onClick={() => onSend(chosenId, guidance.trim())}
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
                value={chosenId}
                onValueChange={(value) => {
                  setChosenId(value)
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
                'It does not read the other conversation: it gets the instructions of the step, what the run started with and the last result. Everyone who sees this project reads what it reports.',
              )}{' '}
              {t(
                'If everyone in the new conversation can read the original, it also receives the last failure report.',
              )}
            </p>
            {requireCheck && (
              <div className="space-y-2">
                <p>
                  {t(
                    'If this step sends or publishes something, check whether it already went out before trying again.',
                  )}
                </p>
                <label className="flex items-center gap-2">
                  <Checkbox checked={checked} onCheckedChange={setChecked} disabled={sending} />
                  {t('I checked')}
                </label>
              </div>
            )}
          </>
        )}
      </ModalBody>
    </Modal>
  )
}
