import { LockKeyhole } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { shortTime } from '../labels'

import { GEMINI_DECISION, intervalLabel, RECOMMENDED_MODEL } from './director-labels'
import { DIRECTOR_INTERVALS, DIRECTOR_LIMITS } from './director-types'
import { DirectorDecisionPicker } from './DirectorDecisionPicker'
import { DirectorModelPicker } from './DirectorModelPicker'
import { NumberChoice } from './NumberChoice'

import type { DirectorLogEntry, DirectorMode, DirectorView } from './director-types'
import type { DirectorWrites } from './useDirectorWrites'

const CHOICES = ['learning', 'autonomous'] as const

function waitingFor(view: DirectorView) {
  if (view.autonomousBlockedReason === 'disabled')
    return t('Bounded automatic replies are disabled on this server.')
  if (view.autonomousBlockedReason === 'paused') return t('Automatic checks are paused.')
  if (view.autonomousBlockedReason === 'needs_auto_replies')
    return [t('Automatic checks'), t('Bounded automatic replies')].join(' → ')

  return t('Berga still needs permission to act. Until then, it only tells you.')
}

export function DirectorPower({
  view,
  busy,
  onMode,
  restoreMode,
}: {
  view: DirectorView
  busy: boolean
  onMode: (mode: DirectorMode) => void
  restoreMode: () => DirectorMode
}) {
  const on = view.mode !== 'off'

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md text-sm text-secondary">
          {t('From time to time, it checks stalled tasks and tells you what needs you.')}
        </p>
        <label className="flex items-center gap-2 text-sm font-medium text-primary">
          <Switch
            checked={on}
            disabled={busy}
            label={t('Director mode')}
            onChange={(enabled) => onMode(enabled ? restoreMode() : 'off')}
          />
          {on ? t('On|director') : t('Off|director')}
        </label>
      </div>
      {on && (
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-medium text-primary">
            {t('What should it do?')}
          </legend>
          {CHOICES.map((mode) => (
            <label
              key={mode}
              className="flex cursor-pointer items-start gap-2 rounded-lg border border-line-control p-3 has-checked:border-line-focus"
            >
              <input
                type="radio"
                name="director-mode"
                className="mt-0.5 accent-current"
                checked={view.mode === mode}
                disabled={busy}
                onChange={() => onMode(mode)}
              />
              <span className="flex flex-col gap-1">
                <span className="text-sm font-medium text-primary">
                  {mode === 'learning' ? t('Just tell me') : t('Handle it when possible')}
                </span>
                <span className="text-xs text-secondary">
                  {mode === 'learning'
                    ? t('It tells you what needs attention without changing any task.')
                    : t('It handles what it can and asks you about the rest.')}
                </span>
                {mode === 'autonomous' && !view.autonomousReady && (
                  <span className="text-xs text-secondary">{waitingFor(view)}</span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </section>
  )
}

function LastCheck({
  entries,
  status,
}: {
  entries?: DirectorLogEntry[]
  status: DirectorView['status']
}) {
  const entry = entries?.find((item) => item.kind === 'wake' || item.kind === 'reset')
  const wake = entry?.kind === 'wake' ? entry : undefined
  const time = shortTime(entry?.kind === 'reset' ? undefined : (wake?.at ?? status.lastWakeAt))
  const items = wake?.items ?? []
  const counts = {
    needs: items.filter(({ verdict }) => verdict === 'needs_you').length,
    finished: items.filter(({ verdict }) => verdict === 'finished').length,
    unblocked: items.filter(({ verdict }) => verdict === 'unblocked').length,
  }
  let summary = t('No summary to show yet.')

  if (Object.values(counts).some(Boolean))
    summary = t('Needs you: {needs} · Finished: {finished} · Unblocked: {unblocked}', counts)
  else if (wake?.outcome === 'nothing_new') summary = t('Nothing new to report.')

  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium text-primary">
        {time ? t('Last check ({time})', { time }) : t('Last check')}
      </p>
      <p className="text-xs text-secondary" aria-live="polite">
        {summary}
      </p>
    </div>
  )
}

export function DirectorBasics({
  teamId,
  view,
  entries,
  writes,
}: {
  teamId: string
  view: DirectorView
  entries?: DirectorLogEntry[]
  writes: DirectorWrites
}) {
  const [primary = { engine: 'berga' }, ...backups] = view.models
  const { busy, save, wake } = writes

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-primary">{t('Check every|director')}</span>
        <NumberChoice
          key={view.intervalMinutes}
          label={t('Check every|director')}
          inputLabel={t('Minutes (5 to 1440)')}
          value={view.intervalMinutes}
          steps={DIRECTOR_INTERVALS}
          min={DIRECTOR_LIMITS.interval.min}
          max={DIRECTOR_LIMITS.interval.max}
          format={intervalLabel}
          busy={busy}
          onSave={(intervalMinutes) => save.mutate({ intervalMinutes })}
        />
      </div>
      {view.managedModels ? (
        <p className="flex items-center gap-2 text-sm font-medium text-primary">
          <LockKeyhole aria-hidden className="size-4 text-secondary" />
          <span className="sr-only">{t('Models managed by Mexerica')}</span>
          Mexerica AI
        </p>
      ) : (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-medium text-primary">{t('Main model')}</p>
            <DirectorModelPicker
              teamId={teamId}
              model={primary}
              personalModels={view.personalModels}
              disabled={busy}
              simple
              onChange={(model) => save.mutate({ models: [model, ...backups] })}
            />
            {backups.length > 0 && (
              <p className="text-xs text-secondary">
                {t('If it reaches its limit, we use another one automatically.')}
              </p>
            )}
          </div>
          <DirectorDecisionPicker view={view} busy={busy} onSave={save.mutate} />
          {(view.personalModels || view.decisionConnections) && (
            <p className="text-xs text-secondary">
              {t('We recommend {model} with {decision}.', {
                model: RECOMMENDED_MODEL,
                decision: GEMINI_DECISION,
              })}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-sunken p-3">
        <LastCheck entries={entries} status={view.status} />
        <Button
          size="sm"
          variant="primary"
          disabled={busy || view.mode === 'off'}
          onClick={() => wake.mutate('now')}
        >
          {t('Check now|director')}
        </Button>
      </div>
    </>
  )
}
