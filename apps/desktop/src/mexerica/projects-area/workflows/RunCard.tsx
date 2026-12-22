import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { locale, t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { formatTokens } from '../../loops/contract'

import { cancelWorkflowRun, decideWorkflowRun, pauseWorkflowRun, resumeWorkflowRun } from './client'
import { notifyWorkflowError } from './errors'
import { runDateLabel } from './labels'
import { isOpenRun } from './model'
import { refreshWorkflows } from './queries'
import { RunStatusChip } from './RunStatusChip'
import { StageLine } from './StageLine'

import type { RunDecision, Workflow, WorkflowRun } from './model'

const decisionError = (decision: RunDecision) =>
  decision === 'approve' ? t('Could not approve the run') : t('Could not ask for changes')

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
  const refresh = () => refreshWorkflows(teamId, userId, projectId)
  const decide = useMutation(
    {
      mutationFn: (decision: RunDecision) => decideWorkflowRun(teamId, projectId, run.id, decision),
      onSuccess: refresh,
      onError: (error: unknown, decision: RunDecision) =>
        notifyWorkflowError(error, decisionError(decision)),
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
  const busy = decide.isPending || pause.isPending || resume.isPending || cancel.isPending
  const current = workflow.stages.at(run.stageIndex)
  const approvalPrompt =
    current?.kind === 'human_approval' && run.status === 'waiting_approval' ? current.prompt : null
  const open = isOpenRun(run.status)
  const when = runDateLabel(run.createdAt)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <RunStatusChip status={run.status} />
        {when && <span className="text-[12px] text-tertiary">{when}</span>}
        {run.cancelledStage === 'finished' && run.tokens > 0 && (
          <span className="text-[12px] text-tertiary">
            {t('{tokens} tokens', { tokens: formatTokens(run.tokens, locale) })}
          </span>
        )}
        {open && (
          <div className="ml-auto flex items-center gap-1">
            {run.status === 'paused' ? (
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => resume.mutate()}>
                {t('Resume|workflow')}
              </Button>
            ) : (
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => pause.mutate()}>
                {t('Pause')}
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
      <StageLine stages={workflow.stages} run={run} />
      {approvalPrompt && (
        <div className="space-y-2">
          <p className="text-[13px] text-main">{approvalPrompt}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy} onClick={() => decide.mutate('approve')}>
              {t('Approve')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => decide.mutate('reject')}
            >
              {t('Ask for changes')}
            </Button>
          </div>
        </div>
      )}
      <RunResult run={run} />
      <AppAlertDialog
        open={confirmCancel}
        destructive
        title={t('Cancel this run?')}
        description={t(
          'The next steps will not start, but a Bot already working may still finish its step.',
        )}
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

function RunResult({ run }: { run: WorkflowRun }) {
  const verdict = run.lastVerdict?.items ?? []

  return (
    <>
      {run.lastOutput && (
        <details className="text-[12.5px]">
          <summary className="w-fit cursor-pointer select-none rounded text-[12px] font-medium text-secondary outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus">
            {t('Last output')}
          </summary>
          <div className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed text-secondary">
            {run.lastOutput}
          </div>
        </details>
      )}
      {verdict.length > 0 && (
        <div className="space-y-1">
          <p className="text-[12px] font-medium text-secondary">{t('Check results')}</p>
          <ul className="space-y-1 text-[12px] text-secondary">
            {verdict.map((item, index) => (
              <li key={`${item.item}:${item.state}:${String(index)}`} className="break-words">
                <span className="font-medium text-main">{item.item}</span> <span>{item.state}</span>
                {item.reason && <span> · {item.reason}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
