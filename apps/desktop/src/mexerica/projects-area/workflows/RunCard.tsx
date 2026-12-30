import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { useTeamRole } from '../../../hooks/useTeamRole'
import { locale, t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { formatTokens } from '../../loops/contract'
import { useTeamConversations } from '../useTeamConversations'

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
import { refreshWorkflows } from './queries'
import { repairStepOf } from './repair'
import { RepairPanel } from './RepairPanel'
import { RunResult } from './RunResult'
import { RunStatusChip } from './RunStatusChip'
import { StageLine } from './StageLine'

import type { RunDecision, Workflow, WorkflowRun } from './model'

type Answer = { decision: RunDecision; version?: number }

function decisionError(decision: RunDecision, repair: boolean): string {
  if (repair) return t('Could not save your decision')

  return decision === 'approve' ? t('Could not approve the run') : t('Could not ask for changes')
}

/** One run of a workflow: its stage line, approval, run controls, last output and check results. */
export function RunCard({
  teamId,
  userId,
  projectId,
  workflow,
  run,
}: {
  teamId: string
  userId: string
  projectId: string
  workflow: Workflow
  run: WorkflowRun
}) {
  const [confirmCancel, setConfirmCancel] = useState(false)
  const stages = run.stages ?? workflow.stages
  const current = stages.at(run.stageIndex)
  const legacyRole = useTeamRole(run.canDecide === undefined ? teamId : undefined)
  const canDecide = run.canDecide ?? (legacyRole === 'ADMINISTRATOR' || legacyRole === 'EDITOR')
  const unavailable =
    !current ||
    (run.status === 'waiting_approval' &&
      current.kind !== 'repair_action' &&
      (current.kind !== 'human_approval' || (canDecide && !current.prompt.trim()))) ||
    (run.failure && current.key !== run.failure.stageKey)
  const sessions = useTeamConversations(teamId, Boolean(run.stepBots?.length))
  const botNames = Object.fromEntries((sessions ?? []).map((row) => [row.sessionId, row.title]))
  const refresh = () => refreshWorkflows(teamId, userId, projectId)
  const decide = useMutation(
    {
      mutationFn: ({ decision, version }: Answer) =>
        decideWorkflowRun(teamId, projectId, run.id, decision, version),
      onSuccess: async (answered: WorkflowRun, { decision }: Answer) => {
        // The automation was edited meanwhile, so the server shows it again instead of changing it.
        if (decision === 'approve' && repairStepOf(answered, current?.key)?.phase === 'awaiting')
          toast.error(t('The automation changed. Review what is shown and decide again.'))
        await refresh()
      },
      onError: async (error: unknown, { decision }: Answer) => {
        notifyWorkflowError(error, decisionError(decision, Boolean(run.repair)))
        if (run.repair) await refresh()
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
  const controlsAllowed =
    canDecide && (current?.kind !== 'confirmation_wait' || wait?.version !== undefined)
  const phase = repairStepOf(run, current?.key)?.phase
  const waitsForOther =
    run.status === 'waiting_approval' && (!canDecide || run.repair?.mine === false)
  const approvalPrompt =
    canDecide && current?.kind === 'human_approval' && run.status === 'waiting_approval'
      ? current.prompt
      : null
  const failure =
    !canDecide && run.failure ? { ...run.failure, choices: [], canGuide: false } : run.failure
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
              waitsForOther ? t('Waiting for approval') : (queueWaitLabel(run) ?? confirmationLabel)
            }
            tone={
              waitsForOther
                ? 'text-tertiary'
                : wait?.status === 'expired' || wait?.status === 'needs_review'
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
        {when && <span className="text-[12px] text-tertiary">{when}</span>}
        {duration && <span className="text-[12px] tabular-nums text-tertiary">{duration}</span>}
        {run.cancelledStage === 'finished' && run.tokens > 0 && (
          <span className="text-[12px] text-tertiary">
            {t('{tokens} tokens', { tokens: formatTokens(run.tokens, locale) })}
          </span>
        )}
        {open && controlsAllowed && (!failure || unavailable) && (
          <div className="ms-auto flex items-center gap-1">
            {!unavailable &&
              (run.status === 'paused' ? (
                <Button size="xs" variant="ghost" disabled={busy} onClick={() => resume.mutate()}>
                  {t('Resume|workflow')}
                </Button>
              ) : (
                (!phase || phase === 'awaiting') && (
                  <Button size="xs" variant="ghost" disabled={busy} onClick={() => pause.mutate()}>
                    {t('Pause')}
                  </Button>
                )
              ))}
            {!unavailable &&
              run.status === 'paused' &&
              wait?.canSkip &&
              wait.version !== undefined && (
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    if (wait.version !== undefined) skip.mutate(wait.version)
                  }}
                >
                  {t('Skip this step')}
                </Button>
              )}
            <Button
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirmCancel(true)}
            >
              {t('Cancel')}
            </Button>
          </div>
        )}
      </div>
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
      {!unavailable && approvalPrompt && (
        <div className="space-y-2">
          <p className="text-[13px] text-main">{approvalPrompt}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => decide.mutate({ decision: 'approve' })}
            >
              {t('Approve')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => decide.mutate({ decision: 'reject' })}
            >
              {t('Ask for changes')}
            </Button>
          </div>
        </div>
      )}
      {!unavailable && run.repair && (
        <RepairPanel
          repair={canDecide ? run.repair : { ...run.repair, choices: [] }}
          status={run.status}
          busy={busy}
          onDecide={(decision, version) => decide.mutate({ decision, version })}
        />
      )}
      {!unavailable && <RunResult run={run} open={phase === 'awaiting'} />}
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
