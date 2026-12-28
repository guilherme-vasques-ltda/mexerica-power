import { useMutation, useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'

import { StepFields } from './StepFields'
import { emptyStep, MAX_READ_STEPS, readsGateInput } from './readsGate'
import { gateStatusQuery, testGate } from './readsGateClient'
import { readsReasonText } from './readsGateText'

import type { ReadsGateDraft } from './readsGate'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

const modeOptions = () => [
  { value: 'none', label: t('None') },
  { value: 'reads', label: t('Reads from my data') },
]
const combineOptions = () => [
  { value: 'any', label: t('Any step matches') },
  { value: 'all', label: t('Every step matches') },
]

export function TriggerReadsGateFields({
  userId,
  peopleDates,
  teamId,
  triggerId,
  draft,
  onChange,
  problem,
  disabled,
  paused,
  removing,
}: {
  teamId: string
  userId: string
  peopleDates: boolean
  triggerId: string
  draft: ReadsGateDraft | null
  onChange: (draft: ReadsGateDraft | null) => void
  problem?: 'steps' | 'consent'
  disabled: boolean
  /** The Trigger is off, so a pause by repeated errors is worth saying. */
  paused: boolean
  /** The saved check is being taken away, so every run will wake the Bot. */
  removing: boolean
}) {
  const modeId = useId()
  const status = useQuery(gateStatusQuery(teamId, triggerId, true))
  const test = useMutation({
    mutationFn: (gate: NonNullable<ReturnType<typeof readsGateInput>['gate']>) =>
      testGate(teamId, triggerId, gate),
    onError: (error) => toast.apiError(t('Could not test the check. Try again.'), error),
  })
  const last = status.data?.lastResult
  const input = draft
    ? readsGateInput(draft, { needsConsent: draft.steps.some((s) => s.op === 'people_date') })
    : null

  return (
    <fieldset className="space-y-3 border-t border-line-control pt-3" disabled={disabled}>
      <legend className="text-secondary">{t('Check before waking')}</legend>
      <AppSelect
        id={modeId}
        ariaLabel={t('Check before waking')}
        value={draft ? 'reads' : 'none'}
        options={modeOptions()}
        onValueChange={(mode) => {
          test.reset()
          onChange(
            mode === 'reads' ? { steps: [emptyStep()], combine: 'any', consent: false } : null,
          )
        }}
      />
      {removing && (
        <p role="status" className="text-xs text-status-warning">
          {t('Without a check, every scheduled run wakes the Bot.')}
        </p>
      )}
      {draft && (
        <>
          {!draft.steps.some((s) => s.op === 'people_date') && (
            <p className="text-xs leading-5 text-secondary">
              {t(
                'Looks only at your own conversations, notes and tasks, with no code. If nothing changed, the Bot is not woken and no tokens are spent.',
              )}
            </p>
          )}
          {draft.steps.map((step, index) => (
            <StepFields
              teamId={teamId}
              userId={userId}
              peopleDates={peopleDates}
              key={index}
              step={step}
              index={index}
              canRemove={draft.steps.length > 1}
              onChange={(next) => {
                test.reset()
                onChange({ ...draft, steps: draft.steps.map((s, i) => (i === index ? next : s)) })
              }}
              onRemove={() => {
                test.reset()
                onChange({ ...draft, steps: draft.steps.filter((_, i) => i !== index) })
              }}
            />
          ))}
          {draft.steps.length < MAX_READ_STEPS && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onChange({ ...draft, steps: [...draft.steps, emptyStep()] })}
            >
              {t('Add step')}
            </Button>
          )}
          {draft.steps.length > 1 && (
            <div className="space-y-1">
              <span className="text-secondary">{t('Wake the Bot when')}</span>
              <AppSelect
                ariaLabel={t('Wake the Bot when')}
                value={draft.combine}
                options={combineOptions()}
                onValueChange={(combine) =>
                  onChange({ ...draft, combine: combine as 'any' | 'all' })
                }
              />
            </div>
          )}
          {problem === 'steps' && (
            <p role="alert" className="text-xs text-status-danger">
              {t('Fill in every step: ids must be valid and counts from 0 to 200.')}
            </p>
          )}
          <label className="flex items-start gap-2 text-secondary">
            <Checkbox
              checked={draft.consent}
              aria-invalid={problem === 'consent' || undefined}
              onCheckedChange={(consent) => onChange({ ...draft, consent })}
            />
            <span>
              {t(
                'I allow Mexerica to read these items of mine before each run. It only reads, never changes anything.',
              )}
            </span>
          </label>
          {problem === 'consent' && (
            <p role="alert" className="text-xs text-status-danger">
              {t('Allow the reads to save this check.')}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!input?.gate || test.isPending}
              onClick={() => input?.gate && test.mutate(input.gate)}
            >
              {test.isPending ? t('Testing…') : t('Test check')}
            </Button>
            {test.data && (
              <p role="status" className="text-xs text-secondary">
                {test.data.wouldWake
                  ? t('The Bot would be woken.')
                  : t('The Bot would not be woken.')}{' '}
                {readsReasonText(test.data.reason)}{' '}
                {t('Nothing was started and no tokens were spent.')}
              </p>
            )}
          </div>
          {last && (
            <p className="text-xs text-secondary">
              {t('Latest check result')}: {clockLabel(last.at, dateTime)} ·{' '}
              {readsReasonText(last.reason)}
            </p>
          )}
          {paused && status.data?.pausedAt && (
            <p role="alert" className="text-xs text-status-warning">
              {t('Paused after repeated errors. Fix the check, then turn the automation on again.')}
            </p>
          )}
        </>
      )}
    </fieldset>
  )
}
