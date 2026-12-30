import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { locale, t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { formatTokens } from '../../loops/contract'
import { useTeamConversations } from '../useTeamConversations'

import { approvalWaitLabel } from './approval-wait'
import {
  cancelWorkflowRun,
  decideWorkflowRun,
  pauseWorkflowRun,
  recoverWorkflowRun,
  resumeWorkflowRun,
} from './client'
import { notifyWorkflowError } from './errors'
import { FailurePanel } from './FailurePanel'
import { confirmationStatusLabel, queueWaitLabel, runDateLabel, runDurationLabel } from './labels'
import { isOpenRun } from './model'
import { PersonQuestionPanel } from './PersonQuestionPanel'
import { refreshWorkflows } from './queries'
import { repairStepOf } from './repair'
import { RepairPanel } from './RepairPanel'
import { RunApproval } from './RunApproval'
import { RunControls } from './RunControls'
import { RunResult } from './RunResult'
import { RunStatusChip } from './RunStatusChip'
import { StageLine } from './StageLine'

import type { RunDecision, Workflow, WorkflowRun } from './model'

type Answer = { decision: RunDecision; version?: number; guidance?: string }

/** One run of a workflow: its stage line, approval, run controls, last output and check results. */
export function RunCard({
  teamId,
  userId,
  projectId,
  workflow,
  run,
  showResult,
  conversationTitle,
}: {
  teamId: string
  userId: string
  projectId: string
  workflow: Workflow
  run: WorkflowRun
  showResult?: boolean
  conversationTitle?: string
}) {
  const [confirmCancel, setConfirmCancel] = useState(false)
  const stages = run.stages ?? workflow.stages
  const current = stages.at(run.stageIndex)
  const unavailable =
    !current ||
    (run.status === 'waiting_approval' &&
      current.kind !== 'repair_action' &&
      (current.kind !== 'human_approval' || !current.prompt.trim())) ||
    (run.failure && current.key !== run.failure.stageKey)
  const sessions = useTeamConversations(teamId, Boolean(run.stepBots?.length))
  const botNames = Object.fromEntries((sessions ?? []).map((row) => [row.sessionId, row.title]))
  const refresh = () => refreshWorkflows(teamId, userId, projectId)
  const decide = useMutation(
    {
      mutationFn: ({ decision, version, guidance }: Answer) =>
        decideWorkflowRun(teamId, projectId, run.id, decision, version, guidance),
      onSuccess: async (answered: WorkflowRun, { decision }: Answer) => {
        // The automation was edited meanwhile, so the server shows it again instead of changing it.
        if (decision === 'approve' && repairStepOf(answered, current?.key)?.phase === 'awaiting')
          toast.error(t('The automation changed. Review what is shown and decide again.'))
        if (!run.repair && (decision === 'reject' || decision === 'return')) {
          if (answered.status === 'failed' && answered.reason === 'rejected')
            toast.success(t('Rejected'))
          if (answered.stageIndex < run.stageIndex) {
            const target = answered.stages?.[answered.stageIndex]

            if (decision === 'return') toast.success(t('Sent back for review'))
            else if (target) toast.success(t('Returned to {stage}', { stage: target.title }))
          }
        }
        await refresh()
      },
      onError: async (error: unknown, { decision }: Answer) => {
        const title =
          !run.repair && decision === 'approve'
            ? t('Could not approve the run')
            : t('Could not save your decision')

        notifyWorkflowError(error, title, decision === 'return')
        await refresh()
      },
    },
    queryClient,
  )
  const pause = useMutation(
    {
      mutationFn: () => pauseWorkflowRun(teamId, projectId, run.id),
      onSuccess: refresh,
      onError: (error: unknown) => notifyWorkflowError(error, t('Could not pause the run')),
    },
    queryClient,
  )
  const resume = useMutation(
    {
      mutationFn: () => resumeWorkflowRun(teamId, projectId, run.id),
      onSuccess: refresh,
      onError: (error: unknown) => notifyWorkflowError(error, t('Could not resume the run')),
    },
    queryClient,
  )
  const cancel = useMutation(
    {
      mutationFn: () => cancelWorkflowRun(teamId, projectId, run.id),
      onSuccess: refresh,
      onError: (error: unknown) => notifyWorkflowError(error, t('Could not cancel the run')),
    },
    queryClient,
  )
  const skip = useMutation(
    {
      mutationFn: (version: number) =>
        recoverWorkflowRun(teamId, projectId, run.id, { choice: 'skip', version }),
      onSuccess: refresh,
      onError: async (error: unknown) => {
        notifyWorkflowError(error, t('Could not save your decision'))
        await refresh()
      },
    },
    queryClient,
  )
  const busy =
    decide.isPending || pause.isPending || resume.isPending || cancel.isPending || skip.isPending
  const { confirmationWait: wait, confirmationRequest } = run
  const confirmationLabel = wait && confirmationStatusLabel(wait.status)
  const controlsAllowed = current?.kind !== 'confirmation_wait' || wait?.version !== undefined
  const phase = repairStepOf(run, current?.key)?.phase
  const waitsForOther = run.repair?.mine === false && run.status === 'waiting_approval'
  const questionActive = run.personQuestion && run.personQuestion.status !== 'available'
  const approval =
    !questionActive && current?.kind === 'human_approval' && run.status === 'waiting_approval'
      ? current
      : null
  const waitingSince = approval && approvalWaitLabel(run.stageStartedAt)
  const rejectTarget = run.stages?.find((stage) => stage.key === approval?.onReject)
  const reviewTarget =
    run.approvalVersion !== undefined
      ? run.stages?.find((stage) => stage.key === approval?.onReturn)
      : undefined
  const reviewingAgent = run.stepBots?.find((step) => step.stageKey === reviewTarget?.key)
  const reviewer = reviewingAgent ? botNames[reviewingAgent.sessionId ?? ''] : conversationTitle
  const { failure } = run
  const open = isOpenRun(run.status)
  const when = runDateLabel(run.createdAt)
  const duration = runDurationLabel(run)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {failure ? (
          <RunStatusChip
            status={run.status}
            label={t('A step failed')}
            tone="text-status-attention"
          />
        ) : (
          <RunStatusChip
            status={run.status}
            label={
              waitsForOther
                ? t('Waiting for approval')
                : run.status === 'failed' && run.reason === 'rejected'
                  ? t('Rejected')
                  : (queueWaitLabel(run) ?? confirmationLabel)
            }
            tone={
              wait?.status === 'expired' || wait?.status === 'needs_review'
                ? 'text-status-attention'
                : undefined
            }
          />
        )}
        {confirmationRequest && (
          <span className="break-all text-[12px] text-secondary">
            {t('Request reference')} <bdi>{confirmationRequest}</bdi>
          </span>
        )}
        {when && (
          <time dateTime={run.createdAt} className="text-[12px] text-tertiary">
            {t('Created {time}', { time: when })}
          </time>
        )}
        {duration && <span className="text-[12px] tabular-nums text-tertiary">{duration}</span>}
        {run.cancelledStage === 'finished' && run.tokens > 0 && (
          <span className="text-[12px] text-tertiary">
            {t('{tokens} tokens', { tokens: formatTokens(run.tokens, locale) })}
          </span>
        )}
        {open && controlsAllowed && (!failure || unavailable) && (
          <RunControls
            status={run.status}
            unavailable={Boolean(unavailable)}
            canPause={!phase || phase === 'awaiting'}
            skipVersion={wait?.canSkip ? wait.version : undefined}
            busy={busy}
            onPause={() => pause.mutate()}
            onResume={() => resume.mutate()}
            onSkip={(version) => skip.mutate(version)}
            onCancel={() => setConfirmCancel(true)}
          />
        )}
      </div>
      {waitingSince && (
        <time dateTime={run.stageStartedAt} className="block text-[12px] text-secondary">
          {waitingSince}
        </time>
      )}
      {unavailable ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-[12.5px] text-secondary">
            {t('The original steps are unavailable. Try again before reviewing this run.')}
          </p>
          <Button size="xs" variant="secondary" onClick={() => void refresh()}>
            {t('Try again')}
          </Button>
        </div>
      ) : (
        <StageLine stages={stages} run={run} botNames={botNames} />
      )}
      {run.status === 'paused' && run.reason === 'conversation_shared' && (
        <p className="text-[12.5px] text-secondary">
          {t(
            'Other people can now read the conversation of this workflow, so the Bot was not called. Make it only yours again and resume, or cancel the run.',
          )}
        </p>
      )}
      {!unavailable && failure && (
        <FailurePanel
          teamId={teamId}
          userId={userId}
          projectId={projectId}
          workflow={{ ...workflow, stages }}
          run={run}
          failure={failure}
          busy={busy}
          onCancel={() => setConfirmCancel(true)}
        />
      )}
      {!unavailable && approval && (
        <RunApproval
          key={`${run.stageIndex}:${run.approvalVersion ?? ''}`}
          stage={run.stages ? approval : { ...approval, onReject: undefined }}
          rejectTarget={rejectTarget?.title}
          reviewTarget={reviewTarget?.title}
          agentName={reviewer}
          busy={busy}
          onAnswer={async (answer) => {
            await decide.mutateAsync({ ...answer, version: run.approvalVersion }).catch(() => null)
          }}
        />
      )}
      {!unavailable && run.personQuestion && (
        <PersonQuestionPanel teamId={teamId} userId={userId} run={run} busy={busy} />
      )}
      {!unavailable && run.repair && (
        <RepairPanel
          repair={run.repair}
          status={run.status}
          busy={busy}
          onDecide={(decision, version) => decide.mutate({ decision, version })}
        />
      )}
      {!unavailable && <RunResult run={run} open={phase === 'awaiting' || showResult === true} />}
      <AppAlertDialog
        open={confirmCancel}
        destructive
        title={t('Cancel this run?')}
        description={
          phase === 'watching'
            ? t('The automation stays on. Nobody will check here whether it is fixed.')
            : t(
                'The next steps will not start, but a Bot already working may still finish its step.',
              )
        }
        confirmLabel={t('Cancel run')}
        cancelLabel={t('Keep running')}
        onConfirm={async () => {
          await cancel.mutateAsync().catch(() => null)
        }}
        onClose={() => setConfirmCancel(false)}
      />
    </div>
  )
}
