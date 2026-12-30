import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { recoverWorkflowRun } from './client'
import { GUIDANCE_LIMIT } from './contract'
import { notifyWorkflowError } from './errors'
import { HandoffModal } from './HandoffModal'
import { refreshWorkflows } from './queries'

import type { RecoverAnswer, Workflow, WorkflowFailure, WorkflowRun } from './contract'

function causeText(cause: WorkflowFailure['cause']): string {
  switch (cause) {
    case 'attempts_exhausted':
      return t('The Bot tried this step several times and did not finish it.')
    case 'no_answer':
      return t('The Bot did not answer in time. It may have done part of this step.')
    case 'bot_missing':
      return t('The Bot conversation of this step is no longer available.')
    case 'reported':
      return t('The Bot said it could not finish this step.')
    case 'interrupted':
    case 'unknown':
      return t('This step did not finish.')
  }
}

/** The steps before the failed one that are done: none of them runs again. */
const readySteps = (workflow: Workflow, run: WorkflowRun) =>
  workflow.stages
    .slice(0, run.stageIndex)
    .filter(
      (stage) => !run.setAside?.some((row) => row.stageKey === stage.key && row.choice === 'skip'),
    )
    .map((stage) => stage.title)

/** Why a step failed, what is already done, and how the person wants the run to go on. */
export function FailurePanel({
  teamId,
  userId,
  projectId,
  workflow,
  run,
  failure,
  busy,
  onCancel,
}: {
  teamId: string
  userId: string
  projectId: string
  workflow: Workflow
  run: WorkflowRun
  failure: WorkflowFailure
  busy: boolean
  onCancel: () => void
}) {
  const guidanceId = useId()
  const [guidance, setGuidance] = useState('')
  const [handing, setHanding] = useState(false)
  const [repeating, setRepeating] = useState<RecoverAnswer | null>(null)
  const refresh = () => refreshWorkflows(teamId, userId, projectId)
  const recover = useMutation(
    {
      mutationFn: (answer: RecoverAnswer) => recoverWorkflowRun(teamId, projectId, run.id, answer),
      onSuccess: refresh,
      onError: async (error: unknown) => {
        notifyWorkflowError(error, t('Could not save your decision'))
        await refresh()
      },
    },
    queryClient,
  )
  const words = failure.canGuide ? guidance.trim() : ''
  const ready = readySteps(workflow, run)
  const waiting = busy || recover.isPending
  const requireCheck = failure.cause !== 'bot_missing' || Boolean(failure.repeat)
  const can = (choice: WorkflowFailure['choices'][number]) => failure.choices.includes(choice)
  const choose = (choice: RecoverAnswer['choice']) => {
    const answer = {
      choice,
      version: failure.version,
      ...(choice === 'retry' && words ? { guidance: words } : {}),
    }

    if (choice === 'retry' && requireCheck) {
      setRepeating(failure.repeat ? { ...answer, repeat: failure.repeat.retry } : answer)
    } else {
      recover.mutate(answer)
    }
  }
  const uncertain =
    Boolean(failure.repeat) || failure.cause === 'no_answer' || failure.cause === 'unknown'
  const missing = failure.cause === 'bot_missing'

  return (
    <div className="space-y-2.5 rounded-lg border border-line-control px-3 py-2.5">
      <p role="status" className="text-[13px] font-medium text-main">
        {causeText(failure.cause)}
      </p>
      {failure.said && (
        <div className="space-y-0.5 text-[12.5px]">
          <p className="text-tertiary">{t('What the Bot said')}</p>
          <p
            dir="auto"
            className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed text-secondary"
          >
            {failure.said}
          </p>
        </div>
      )}
      {ready.length > 0 && (
        <p className="break-words text-[12.5px] text-secondary">
          {t('Already done, and kept: {steps}', { steps: ready.join(', ') })}
        </p>
      )}
      {failure.choices.length === 0 && (
        <p className="text-[12.5px] text-secondary">
          {t('Waiting for someone who can run this workflow to choose how to go on.')}
        </p>
      )}
      {can('retry') && (
        <div className="space-y-1">
          {failure.canGuide && (
            <>
              <label htmlFor={guidanceId} className="block text-[12.5px] text-main">
                {t('Guidance for the Bot (optional)')}
              </label>
              <textarea
                id={guidanceId}
                dir={guidance ? 'auto' : undefined}
                rows={2}
                maxLength={GUIDANCE_LIMIT}
                value={guidance}
                disabled={waiting}
                placeholder={t('For example: do only the first part')}
                onChange={(event) => setGuidance(event.target.value)}
                className={`${fieldClass} block resize-y py-1.5`}
              />
            </>
          )}
          <p className="text-[12px] text-tertiary">
            {t(
              'If this step sends or publishes something, check whether it already went out before trying again.',
            )}
          </p>
        </div>
      )}
      {failure.choices.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {can('retry') && (
            <Button
              size="sm"
              variant={uncertain || missing ? 'secondary' : 'primary'}
              disabled={waiting}
              onClick={() => choose('retry')}
            >
              {words ? t('Try again with this guidance') : t('Try again')}
            </Button>
          )}
          {can('handoff') && (
            <Button
              size="sm"
              variant={missing ? 'primary' : 'secondary'}
              disabled={waiting}
              onClick={() => setHanding(true)}
            >
              {t('Hand to another Bot')}
            </Button>
          )}
          {can('confirm') && (
            <Button
              size="sm"
              variant="secondary"
              disabled={waiting}
              onClick={() => choose('confirm')}
            >
              {t('I checked it, go on')}
            </Button>
          )}
          {can('skip') && (
            <Button size="sm" variant="secondary" disabled={waiting} onClick={() => choose('skip')}>
              {t('Skip this step')}
            </Button>
          )}
          {can('cancel') && (
            <Button size="sm" variant="ghost" disabled={waiting} onClick={onCancel}>
              {t('Cancel run')}
            </Button>
          )}
        </div>
      )}
      {can('skip') && (
        <p className="text-[12px] text-tertiary">
          {t('If you skip it, the next step is told that this one has no result.')}
        </p>
      )}
      {repeating && (
        <AppAlertDialog
          open
          title={t('Check before repeating')}
          description={t(
            'If this step sends or publishes something, check whether it already went out before trying again.',
          )}
          confirmLabel={t('Try again')}
          cancelLabel={t('Cancel')}
          onConfirm={() => recover.mutate(repeating)}
          onClose={() => setRepeating(null)}
        />
      )}
      {handing && (
        <HandoffModal
          key={failure.version}
          requireCheck={requireCheck}
          teamId={teamId}
          userId={userId}
          projectId={projectId}
          workflow={workflow}
          run={run}
          stageKey={failure.stageKey}
          initialGuidance={words}
          sending={recover.isPending}
          onSend={(sessionId, said) =>
            recover.mutate({
              choice: 'handoff',
              version: failure.version,
              sessionId,
              ...(failure.repeat ? { repeat: failure.repeat.handoff } : {}),
              ...(said ? { guidance: said } : {}),
            })
          }
          onClose={() => setHanding(false)}
        />
      )}
    </div>
  )
}
