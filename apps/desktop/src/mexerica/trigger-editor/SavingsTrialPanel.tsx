import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'
import { askHome } from '../home/client'

import { savingsTrialQuery, trialTasksQuery } from './savingsTrialClient'

import type { SavingsTrialReport } from './savingsTrialClient'

type TrialAction = { kind: 'start'; taskId: string } | { kind: 'discard'; id: string }

export function SavingsTrialPanel({
  teamId,
  userId,
  triggerId,
  disabled,
  onReview,
}: {
  teamId: string
  userId: string
  triggerId: string
  disabled: boolean
  onReview: (taskId: string) => void
}) {
  const [taskId, setTaskId] = useState('')
  const [consent, setConsent] = useState(false)
  const [discardId, setDiscardId] = useState<string>()
  const key = savingsTrialQuery(teamId, triggerId)
  const query = useQuery(key)
  const cache = useQueryClient()
  const view = query.data
  const tasks = useQuery(trialTasksQuery(teamId, userId, Boolean(view?.eligible && !view.trial)))
  const write = useMutation({
    mutationFn: (action: TrialAction) =>
      askHome(
        teamId,
        action.kind === 'start'
          ? { kind: 'startSavingsTrial', triggerId, taskId: action.taskId, consent: true }
          : { kind: 'discardSavingsTrial', triggerId, id: action.id },
      ),
    onSuccess: async () => {
      setConsent(false)
      setTaskId('')
      await cache.invalidateQueries({ queryKey: key.queryKey })
    },
    onError: (error) =>
      toast.apiError(t('Could not save your choice'), error, {
        fallback: t('Check your connection and try again.'),
      }),
  })

  if (query.isError)
    return (
      <div className="space-y-1 text-xs text-secondary">
        <p role="status">{t('Could not load the savings trial')}</p>
        <Button type="button" size="xs" variant="secondary" onClick={() => void query.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  if (!view || (!view.eligible && !view.trial)) return null

  return (
    <fieldset className="space-y-2 border-t border-line-control pt-3" disabled={write.isPending}>
      <legend className="font-medium text-primary">{t('Test automation savings')}</legend>
      <p className="text-xs text-secondary">
        {t('The Agent keeps running and using AI during the trial.')}
      </p>
      {view.trial ? (
        <>
          {view.trial.state === 'stopped' ? (
            <p role="status" className="text-xs text-status-warning">
              {t('The trial stopped because the automation, task or access changed.')}
            </p>
          ) : (
            <TrialReport report={view.trial} disabled={disabled} onReview={onReview} />
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => setDiscardId(view.trial?.id)}
          >
            {t('Discard')}
          </Button>
        </>
      ) : (
        <>
          {tasks.isPending && (
            <p role="status" className="text-xs">
              {t('Loading…')}
            </p>
          )}
          {tasks.isError && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => void tasks.refetch()}
            >
              {t('Try again')}
            </Button>
          )}
          {tasks.data?.length === 0 && (
            <p role="status" className="text-xs text-secondary">
              {t('No tasks to show.')}
            </p>
          )}
          {tasks.data && tasks.data.length > 0 && !tasks.isError && (
            <>
              <AppSelect
                ariaLabel={t('Task')}
                placeholder={t('Task')}
                value={taskId}
                options={tasks.data}
                disabled={disabled}
                onValueChange={(id) => {
                  setTaskId(id)
                  setConsent(false)
                }}
              />
              <label className="flex items-start gap-2 text-xs text-secondary">
                <Checkbox
                  checked={consent}
                  disabled={!taskId || disabled}
                  onCheckedChange={setConsent}
                />
                <span>{t('Read only whether this task is done, to test the check.')}</span>
              </label>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={disabled || !consent || !tasks.data.some((item) => item.value === taskId)}
                onClick={() => write.mutate({ kind: 'start', taskId })}
              >
                {t('Start')}
              </Button>
            </>
          )}
        </>
      )}
      <ConfirmDialog
        open={Boolean(discardId)}
        destructive
        title={t('Discard')}
        description={t(
          'The trial history will be removed. The automation will keep its current settings.',
        )}
        confirmLabel={t('Discard')}
        onClose={() => setDiscardId(undefined)}
        onConfirm={() => {
          if (discardId) write.mutate({ kind: 'discard', id: discardId })
          setDiscardId(undefined)
        }}
      />
    </fieldset>
  )
}

export function TrialReport({
  report,
  disabled,
  onReview,
}: {
  report: SavingsTrialReport
  disabled: boolean
  onReview: (taskId: string) => void
}) {
  return (
    <div className="space-y-2 text-xs text-secondary">
      <p role="status">
        {report.state === 'finished'
          ? t('Completed')
          : `${t('In progress')} · ${report.runs.length}/${report.maxRuns}`}
      </p>
      <p>
        {t('{avoidable} of {count} comparable runs could leave the Agent asleep.', {
          avoidable: report.avoidable,
          count: report.comparable,
        })}
      </p>
      {report.missed > 0 && (
        <p className="text-status-warning">
          {t('Keep your current settings. The check would have missed a run with news.')}
        </p>
      )}
      {!report.readyToReview && !report.missed && (
        <p>
          {report.state === 'finished'
            ? t(
                'The trial ended without enough comparable results. Keep your settings or discard the trial to start over.',
              )
            : t('Wait for a matching run with news and a matching quiet run before reviewing.')}
        </p>
      )}
      {report.runs.length > 0 && (
        <details className="space-y-1">
          <summary>
            {t('History')} · {t('{count} excluded', { count: report.excluded })}
          </summary>
          <ol className="space-y-2">
            {report.runs.toReversed().map((run) => (
              <li key={run.at} className="flex flex-wrap gap-x-2">
                <time dateTime={run.at}>
                  {clockLabel(run.at, { dateStyle: 'medium', timeStyle: 'short' })}
                </time>
                <span>
                  {checkLabel(run.check)} · {outcomeLabel(run.outcome)}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
      {report.readyToReview && (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          disabled={disabled}
          onClick={() => onReview(report.taskId)}
        >
          {t('Fill in check for review')}
        </Button>
      )}
    </div>
  )
}

function checkLabel(check: SavingsTrialReport['runs'][number]['check']) {
  if (check === 'baseline') return t('Starting point recorded')
  if (check === 'wake') return t('Would wake the Agent')
  if (check === 'skip') return t('Would leave the Agent asleep')

  return t('Unavailable')
}

function outcomeLabel(outcome: SavingsTrialReport['runs'][number]['outcome']) {
  if (outcome === 'news') return t('Ran, with news')
  if (outcome === 'quiet') return t('Ran, nothing new')

  return t('Result not recorded')
}
