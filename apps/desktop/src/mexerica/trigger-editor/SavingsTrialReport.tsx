import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'

import type { SavingsTrialReport } from './savingsTrialClient'

type Choices = { value: string; label: string }[]

export function TrialReport({
  report,
  disabled,
  tasks,
  onReview,
}: {
  report: SavingsTrialReport
  disabled: boolean
  /** The person's open tasks, once they loaded. */
  tasks?: Choices
  onReview: (taskId: string) => void
}) {
  return (
    <div className="space-y-2 text-xs text-secondary">
      <p role="status">
        {report.state === 'finished'
          ? t('Completed')
          : `${t('In progress')} · ${report.runs.length}/${report.maxRuns}`}
      </p>
      {report.comparable > 0 && (
        <p>
          {t('{avoidable} of {count} comparable runs could leave the Agent asleep.', {
            avoidable: report.avoidable,
            count: report.comparable,
          })}
        </p>
      )}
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
            : t('Review requires both a matching run with news and a matching quiet run.')}
        </p>
      )}
      {report.runs.length > 0 && (
        <details className="space-y-1">
          <summary className="cursor-pointer">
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
        <TrialReview taskId={report.taskId} tasks={tasks} disabled={disabled} onReview={onReview} />
      )}
    </div>
  )
}

/** A proven trial usually ends with its task done, and a check on it would never wake the Agent. */
function TrialReview({
  taskId,
  tasks,
  disabled,
  onReview,
}: {
  taskId: string
  tasks?: Choices
  disabled: boolean
  onReview: (taskId: string) => void
}) {
  const [next, setNext] = useState('')
  const open = (id: string) => tasks?.some((task) => task.value === id) === true
  const target = open(taskId) ? taskId : next

  return (
    <>
      {tasks && !open(taskId) && (
        <>
          <p>
            {t(
              'This task is already done, so a check on it would not wake the Agent again. Choose the next task to watch.',
            )}
          </p>
          {tasks.length ? (
            <AppSelect
              ariaLabel={t('Task|personalTasks')}
              placeholder={t('Task|personalTasks')}
              value={next}
              options={tasks}
              disabled={disabled}
              onValueChange={setNext}
            />
          ) : (
            <p role="status">{t('No open tasks. Create one in My tasks first.')}</p>
          )}
        </>
      )}
      <Button
        type="button"
        size="xs"
        variant="secondary"
        disabled={disabled || !open(target)}
        onClick={() => onReview(target)}
      >
        {t('Fill in check for review')}
      </Button>
    </>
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
