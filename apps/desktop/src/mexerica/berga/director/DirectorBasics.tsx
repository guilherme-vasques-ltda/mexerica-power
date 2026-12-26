import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Clock3, LockKeyhole } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'
import { shortTime } from '../labels'

import { directorPause, GEMINI_DECISION, RECOMMENDED_MODEL } from './director-labels'
import { DirectorDecisionPicker } from './DirectorDecisionPicker'
import { DirectorModelPicker } from './DirectorModelPicker'
import { DirectorInterval } from './DirectorInterval'

import type { DirectorLogEntry, DirectorMode, DirectorView } from './director-types'
import type { DirectorWrites } from './useDirectorWrites'

const CHOICES = ['learning', 'autonomous'] as const

function waitingFor(view: DirectorView) {
  if (view.autonomousBlockedReason === 'disabled')
    return t('Bounded automatic replies are disabled on this server.')
  if (view.autonomousBlockedReason === 'paused') return t('Automatic checks are paused.')
  if (view.autonomousBlockedReason === 'needs_auto_replies')
    return [
      t('Berga still needs permission to act. Until then, it only tells you.'),
      [t('Schedule'), t('Automatic checks'), t('Bounded automatic replies')].join(' → '),
    ].join(' ')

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
      <div className="flex items-center justify-between gap-4">
        <p className="text-[13px] leading-5 text-secondary">
          {t('From time to time, it checks stalled tasks and tells you what needs you.')}
        </p>
        <label className="flex shrink-0 items-center gap-2 text-[13px] font-medium text-primary">
          {on ? t('On|director') : t('Off|director')}
          <Switch
            checked={on}
            saving={busy}
            label={t('Director mode')}
            onChange={(enabled) => onMode(enabled ? restoreMode() : 'off')}
          />
        </label>
      </div>
      {on && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-primary">{t('What should it do?')}</h3>
          <RadioGroup
            aria-label={t('What should it do?')}
            value={view.mode}
            disabled={busy}
            onValueChange={(next: string) => {
              const selected = CHOICES.find((choice) => next === choice)

              if (selected) onMode(selected)
            }}
            className="grid gap-3 @lg:grid-cols-2"
          >
            {CHOICES.map((mode) => (
              <Radio.Root
                key={mode}
                value={mode}
                className="flex min-w-0 cursor-pointer items-start gap-2 rounded-[10px] border border-line-control p-3 text-start outline-none transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus motion-reduce:transition-none data-[checked]:border-action-primary data-[checked]:bg-state-selected data-[disabled]:cursor-not-allowed"
              >
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-line-control bg-surface-sheet">
                  <Radio.Indicator className="size-4 shrink-0 rounded-full border-4 border-action-primary" />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-[13px] font-semibold text-primary">
                    {mode === 'learning' ? t('Just tell me') : t('Handle it when possible')}
                  </span>
                  <span className="text-pretty text-[12.5px] leading-4 text-secondary">
                    {mode === 'learning'
                      ? t('It tells you what needs attention without changing any task.')
                      : t('It handles what it can and asks you about the rest.')}
                  </span>
                </span>
              </Radio.Root>
            ))}
          </RadioGroup>
          {(!view.autonomousReady || view.autonomousBlockedReason) && (
            <p className="text-[12.5px] text-secondary" role="status">
              {waitingFor(view)}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function LastCheck({ entries, view }: { entries?: DirectorLogEntry[]; view: DirectorView }) {
  const { status } = view
  const on = view.mode !== 'off'
  const next = on && view.autonomousBlockedReason !== 'paused' ? shortTime(status.nextWakeAt) : ''
  const entry = entries?.find((item) => item.kind === 'wake' || item.kind === 'reset')
  const wake = entry?.kind === 'wake' ? entry : undefined
  const time = shortTime(entry?.kind === 'reset' ? undefined : (wake?.at ?? status.lastWakeAt))
  const items = wake?.items ?? []
  const sent = items.filter(
    (line) => line.reason === 'sent_auto' && line.verdict === 'unblocked',
  ).length
  const queued = items.filter((line) => line.reason === 'queued').length
  const counts = {
    needs: items.filter(({ verdict }) => verdict === 'needs_you').length,
    finished: items.filter(({ verdict }) => verdict === 'finished').length,
    unblocked: items.filter(({ verdict }) => verdict === 'unblocked').length - sent,
  }
  let summary = t('No summary to show yet.')

  if (Object.values(counts).some(Boolean))
    summary = t('Needs you: {needs} · Finished: {finished} · Unblocked: {unblocked}', counts)
  else if ((wake?.outcome ?? status.lastOutcome) === 'nothing_new')
    summary = t('Nothing new to report.')
  if (sent || queued) {
    summary = [
      counts.needs && [t('Needs you'), counts.needs].join(' '),
      counts.finished && [t('Finished|director'), counts.finished].join(' '),
      sent && t('Sent automatically'),
      queued && [t('Queued'), '(' + String(queued) + ')'].join(' '),
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const pause =
    on && directorPause(status.lastSkipReason ?? (wake?.outcome === 'failed' ? 'error' : undefined))
  const today =
    on && status.modelWakesToday !== undefined && status.noticesToday !== undefined
      ? t('AI checks {checks} · Notices {notices}', {
          checks: [status.modelWakesToday, view.dailyModelWakeLimit].join('/'),
          notices: [status.noticesToday, view.dailyNoticeLimit].join('/'),
        })
      : undefined

  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium text-primary">
        {time ? t('Last check ({time})', { time }) : t('Last check')}
      </p>
      <p className="text-xs text-secondary" aria-live="polite">
        {pause || summary}
      </p>
      {pause && items.some((item) => item.verdict === 'needs_you') && (
        <p className="text-xs text-secondary">{summary}</p>
      )}
      {(next || today) && (
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-secondary">
          {next && (
            <span>
              {t('Next check')} <time dateTime={status.nextWakeAt}>{next}</time>
            </span>
          )}
          {today && <span>{today}</span>}
          {today && <span>{t('One AI check can involve several model calls.')}</span>}
        </p>
      )}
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
      <DirectorInterval
        value={view.intervalMinutes}
        busy={busy}
        onSave={(intervalMinutes) => save.mutate({ intervalMinutes })}
      />
      {view.managedModels ? (
        <div className="flex items-center justify-between gap-3 text-sm font-medium text-primary">
          <h3>{t('Models')}</h3>
          <div className="flex items-center gap-2">
            <LockKeyhole aria-hidden className="size-4 text-secondary" />
            <span className="sr-only">{t('Models managed by Mexerica')}</span>
            Mexerica AI
          </div>
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-3 @lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="text-sm font-medium text-primary">{t('Main model')}</h3>
            <DirectorModelPicker
              teamId={teamId}
              model={primary}
              exclude={backups}
              personalModels={view.personalModels}
              disabled={busy}
              simple
              onChange={(model) => save.mutate({ models: [model, ...backups] })}
            />
            {(!!view.personalModels?.length || !!view.decisionConnections?.length) && (
              <p className="text-balance text-xs leading-4 text-secondary">
                {t('We recommend {model} with {decision}.', {
                  model: RECOMMENDED_MODEL,
                  decision: GEMINI_DECISION,
                })}
              </p>
            )}
            {backups.length > 0 && (
              <p className="text-xs text-secondary">
                {t('If it reaches its limit, we use another one automatically.')}
              </p>
            )}
          </div>
          <DirectorDecisionPicker view={view} busy={busy} onSave={save.mutate} />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-surface-panel p-3">
        <div className="flex items-center gap-3">
          <Clock3 aria-hidden className="size-4 shrink-0 text-tertiary" />
          <LastCheck entries={entries} view={view} />
        </div>
        <Button
          size="sm"
          variant="primary"
          disabled={busy || view.mode === 'off' || view.autonomousBlockedReason === 'paused'}
          onClick={() => wake.mutate('now')}
        >
          {t('Check now|director')}
        </Button>
      </div>
    </>
  )
}
