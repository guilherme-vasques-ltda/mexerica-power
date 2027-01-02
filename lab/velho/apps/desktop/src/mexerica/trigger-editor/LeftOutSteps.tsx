import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { openBotEditor } from '../bot-settings/openBotEditor'
import { clockLabel } from '../clock-format/preference'

import { kindLabel } from './kindLabel'

import type { AutomationAction } from './automationAction'
import type { LeftOutRun, LeftOutStep } from './permissions'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

/** The steps the latest runs did not do, each allowed from here when the list can hold it. */
export function LeftOutSteps({
  runs,
  disabled,
  botId,
  onAllow,
}: {
  runs: LeftOutRun[]
  /** Nothing new is allowed now: unsaved changes, or a Bot the list does not hold for. */
  disabled: boolean
  /** The Bot whose access the owner can open from here. */
  botId?: string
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
                  key={`${step.kind ?? ''} ${step.target ?? ''} ${step.otherChannel ?? ''} ${step.ownWork ?? ''} ${String(step.unanswered)}`}
                  step={step}
                  botId={botId}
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

function stepLabel({ kind, otherChannel, ownWork }: LeftOutStep) {
  if (kind) return kindLabel(kind)
  if (otherChannel === 'post') return t('Post in another channel')
  if (otherChannel === 'use') return t('Read or react in another channel')
  if (ownWork) return ownWork === 'command' ? t('Run a command') : t('Edit a file')

  return t('An action that always needs you')
}

function Step({
  step,
  disabled,
  botId,
  onAllow,
}: {
  step: LeftOutStep
  disabled: boolean
  botId?: string
  onAllow: (action: AutomationAction) => void
}) {
  const what = useId()
  const { kind, target, unanswered, allowed } = step
  const fullAccess = Boolean(step.otherChannel ?? step.ownWork)

  return (
    <li className="flex items-start gap-2">
      <div id={what} className="min-w-0 flex-1 space-y-1">
        <p className="text-xs text-secondary">{stepLabel(step)}</p>
        {fullAccess && (
          <p className="text-xs leading-5 text-main">
            {t(
              'Nobody was here to approve it. To let it happen on its own, turn on “Full Access” for this Bot.',
            )}
          </p>
        )}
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
      {fullAccess && botId && (
        <Button
          type="button"
          variant="secondary"
          size="xs"
          aria-describedby={what}
          onClick={(event) => openBotEditor(botId, 'connections', event.currentTarget)}
        >
          {t('Change access')}
        </Button>
      )}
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
