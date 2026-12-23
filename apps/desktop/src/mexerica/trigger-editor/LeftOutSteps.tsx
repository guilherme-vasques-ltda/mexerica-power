import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'

import { kindLabel } from './kindLabel'

import type { AutomationAction } from './automationAction'
import type { LeftOutRun, LeftOutStep } from './permissions'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

/** The steps the latest runs did not do, each allowed from here when the list can hold it. */
export function LeftOutSteps({
  runs,
  disabled,
  onAllow,
}: {
  runs: LeftOutRun[]
  /** Nothing new is allowed now: unsaved changes, or a Bot the list does not hold for. */
  disabled: boolean
  onAllow: (action: AutomationAction) => void
}) {
  const heading = useId()

  if (!runs.length) return null

  return (
    <div className="space-y-2">
      <p id={heading} className="text-secondary">
        {t('What was left out')}
      </p>
      <ul aria-labelledby={heading} className="space-y-2">
        {runs.map((run) => (
          <li key={run.id} className="space-y-2 rounded-lg border border-line-control p-2.5">
            <p className="text-xs text-secondary">
              {clockLabel(run.at, dateTime)} ·{' '}
              {t('Steps not done: {count}', { count: run.steps.length })}
            </p>
            <ul className="space-y-2">
              {run.steps.map((step) => (
                <Step
                  key={`${step.kind ?? ''} ${step.target ?? ''} ${String(step.unanswered)}`}
                  step={step}
                  disabled={disabled}
                  onAllow={onAllow}
                />
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="text-xs leading-5 text-secondary">
        {t(
          'What you allow counts from the next run. Running it now repeats the whole job, including what already worked.',
        )}
      </p>
    </div>
  )
}

function Step({
  step: { kind, target, unanswered, allowed },
  disabled,
  onAllow,
}: {
  step: LeftOutStep
  disabled: boolean
  onAllow: (action: AutomationAction) => void
}) {
  const what = useId()

  return (
    <li className="flex items-start gap-2">
      <div id={what} className="min-w-0 flex-1 space-y-1">
        <p className="text-xs text-secondary">
          {kind ? kindLabel(kind) : t('An action that always needs you')}
        </p>
        {target && (
          <p className="break-all text-main">
            <bdi dir="ltr">{target}</bdi>
          </p>
        )}
        {kind && !target && (
          <p className="text-xs text-secondary">{t('It cannot be allowed here.')}</p>
        )}
        {unanswered && <p className="text-xs text-secondary">{t('Nobody answered in time.')}</p>}
      </div>
      {kind &&
        target &&
        (allowed ? (
          <p className="text-xs text-secondary">{t('Allowed now')}</p>
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={disabled}
            aria-describedby={what}
            onClick={() => onAllow({ kind, target })}
          >
            {t('Allow')}
          </Button>
        ))}
    </li>
  )
}
