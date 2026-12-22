import { useMutation, useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { clockLabel } from '../clock-format/preference'

import { emptyStep, MAX_READ_STEPS, readsGateInput } from './readsGate'
import { gateStatusQuery, testGate } from './readsGateClient'
import { readsReasonText } from './readsGateText'

import type { ReadsGateDraft, ReadsStepDraft } from './readsGate'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

const modeOptions = () => [
  { value: 'none', label: t('None') },
  { value: 'reads', label: t('Reads from my data') },
]
const opOptions = () => [
  { value: 'conversation_new_messages', label: t('New messages in a conversation') },
  { value: 'notes_changed', label: t('Notes changed') },
  { value: 'task_status', label: t('Task changed') },
]
const statusOptions = () => [
  { value: '', label: t('Any status') },
  { value: 'open', label: t('Not done') },
  { value: 'completed', label: t('Done') },
  { value: 'archived', label: t('Archived') },
  { value: 'missing', label: t('Deleted') },
]
const combineOptions = () => [
  { value: 'any', label: t('Any step matches') },
  { value: 'all', label: t('Every step matches') },
]

function StepFields({
  step,
  index,
  onChange,
  onRemove,
  canRemove,
}: {
  step: ReadsStepDraft
  index: number
  onChange: (step: ReadsStepDraft) => void
  onRemove: () => void
  canRemove: boolean
}) {
  const label = t('Step {number}', { number: index + 1 })

  return (
    <div className="space-y-2 rounded-lg border border-line-control p-2.5">
      <div className="flex items-center gap-2">
        <AppSelect
          className="min-w-0 flex-1"
          ariaLabel={label}
          value={step.op}
          options={opOptions()}
          onValueChange={(op) => onChange({ ...emptyStep(op as ReadsStepDraft['op']) })}
        />
        {canRemove && (
          <IconButton
            type="button"
            label={t('Remove step')}
            icon={<X aria-hidden />}
            onClick={onRemove}
          />
        )}
      </div>
      {step.op !== 'notes_changed' && (
        <label className="block space-y-1 text-secondary">
          <span>
            {step.op === 'task_status' ? t('Task ID|personalTasks') : t('Conversation ID')}
          </span>
          <input
            className={`${fieldClass} block h-9`}
            maxLength={128}
            value={step.target}
            onChange={(event) => onChange({ ...step, target: event.target.value })}
          />
        </label>
      )}
      {step.op === 'notes_changed' && (
        <label className="block space-y-1 text-secondary">
          <span>
            {t('Category')} · {t('Optional')}
          </span>
          <input
            className={`${fieldClass} block h-9`}
            maxLength={40}
            value={step.category}
            onChange={(event) => onChange({ ...step, category: event.target.value })}
          />
        </label>
      )}
      {step.op === 'task_status' ? (
        <div className="space-y-1">
          <span className="text-secondary">{t('Changes to')}</span>
          <AppSelect
            ariaLabel={t('Changes to')}
            value={step.to}
            options={statusOptions()}
            onValueChange={(to) => onChange({ ...step, to: to as ReadsStepDraft['to'] })}
          />
        </div>
      ) : (
        <label className="block space-y-1 text-secondary">
          <span>{t('More than (new items)')}</span>
          <input
            className={`${fieldClass} block h-9`}
            type="number"
            min={0}
            max={200}
            step={1}
            value={step.greaterThan}
            onChange={(event) => onChange({ ...step, greaterThan: event.target.value })}
          />
        </label>
      )}
    </div>
  )
}

export function TriggerReadsGateFields({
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
  const input = draft ? readsGateInput(draft, { needsConsent: false }) : null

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
          <p className="text-xs leading-5 text-secondary">
            {t(
              'Looks only at your own conversations, notes and tasks, with no code. If nothing changed, the Bot is not woken and no tokens are spent.',
            )}
          </p>
          {draft.steps.map((step, index) => (
            <StepFields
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
