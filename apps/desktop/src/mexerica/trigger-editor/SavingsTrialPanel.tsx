import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { personalTasksQuery } from '../calendar/personalClient'
import { askHome, HomeError } from '../home/client'

import { openTaskChoices, savingsTrialQuery } from './savingsTrialClient'
import { TrialReport } from './SavingsTrialReport'

export { TrialReport } from './SavingsTrialReport'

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
  const trial = view?.trial
  const picksTask = view?.eligible && (!trial || (trial.state !== 'stopped' && trial.readyToReview))
  const tasks = useQuery({
    ...personalTasksQuery(teamId, userId),
    enabled: picksTask === true,
    select: (value) => value && openTaskChoices(value.items),
  })
  const write = useMutation({
    mutationFn: (action: TrialAction) =>
      askHome(
        teamId,
        action.kind === 'start'
          ? { kind: 'startSavingsTrial', triggerId, taskId: action.taskId, consent: true }
          : { kind: 'discardSavingsTrial', triggerId, id: action.id },
      ),
    onSuccess: () => {
      setConsent(false)
      setTaskId('')
    },
    onError: (error) => {
      if (error instanceof HomeError && error.status === 409)
        toast.error(
          t('Could not save your choice'),
          t('This view was out of date. Reopen the editor before trying again.'),
        )
      else
        toast.apiError(t('Could not save your choice'), error, {
          fallback: t('Check your connection and try again.'),
        })
    },
    onSettled: () =>
      Promise.all([cache.invalidateQueries({ queryKey: key.queryKey }), tasks.refetch()]),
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
  if (!view || (!view.eligible && !trial)) return null

  return (
    <details open={Boolean(trial)} className="border-t border-line-control pt-3">
      <summary className="cursor-pointer text-secondary">{t('Test automation savings')}</summary>
      <fieldset
        aria-label={t('Test automation savings')}
        className="min-w-0 space-y-2 pt-2 text-xs text-secondary"
        disabled={write.isPending}
      >
        <p className="leading-5">
          {t(
            'See how many runs could be skipped if the Agent only ran when a task you choose is done. The Agent keeps running and using AI during the test.',
          )}
        </p>
        {trial ? (
          <>
            {trial.state === 'stopped' ? (
              <p role="status" className="text-status-warning">
                {t('The trial stopped because the automation, task or access changed.')}
              </p>
            ) : (
              <TrialReport
                report={trial}
                tasks={tasks.data ?? undefined}
                disabled={disabled}
                onReview={onReview}
              />
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setDiscardId(trial.id)}
            >
              {t('Discard test')}
            </Button>
          </>
        ) : (
          <>
            {tasks.isPending && <p role="status">{t('Loading…')}</p>}
            {(tasks.isError || tasks.data === null) && (
              <>
                <p role="status">{t('Could not load your tasks.')}</p>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => void tasks.refetch()}
                >
                  {t('Try again')}
                </Button>
              </>
            )}
            {tasks.data?.length === 0 && (
              <p role="status">{t('No open tasks. Create one in My tasks first.')}</p>
            )}
            {!tasks.isError && tasks.data && tasks.data.length > 0 && (
              <>
                <AppSelect
                  ariaLabel={t('Task|personalTasks')}
                  placeholder={t('Task|personalTasks')}
                  value={taskId}
                  options={tasks.data}
                  disabled={disabled}
                  onValueChange={(id) => {
                    setTaskId(id)
                    setConsent(false)
                  }}
                />
                <label className="flex items-start gap-2">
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
                  disabled={
                    disabled || !consent || !tasks.data.some((item) => item.value === taskId)
                  }
                  onClick={() => write.mutate({ kind: 'start', taskId })}
                >
                  {t('Start test')}
                </Button>
              </>
            )}
          </>
        )}
      </fieldset>
      <ConfirmDialog
        open={Boolean(discardId)}
        destructive
        title={t('Discard test')}
        description={t(
          'The trial history will be removed. The automation will keep its current settings.',
        )}
        confirmLabel={t('Discard test')}
        onClose={() => setDiscardId(undefined)}
        onConfirm={() => {
          if (discardId) write.mutate({ kind: 'discard', id: discardId })
          setDiscardId(undefined)
        }}
      />
    </details>
  )
}
