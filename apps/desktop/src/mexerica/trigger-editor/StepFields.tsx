import { X } from 'lucide-react'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { PeopleDateFields } from './PeopleDateFields'
import { emptyStep } from './readsGate'
import type { ReadsStepDraft } from './readsGate'

const opOptions = (dates: boolean) => [
  ...(dates ? [{ value: 'people_date', label: t('A date in People is today') }] : []),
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

export function StepFields({
  teamId,
  userId,
  peopleDates,
  step,
  index,
  onChange,
  onRemove,
  canRemove,
}: {
  teamId: string
  userId: string
  peopleDates: boolean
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
          options={opOptions(peopleDates || step.op === 'people_date')}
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
      {step.op === 'people_date' ? (
        <PeopleDateFields teamId={teamId} userId={userId} step={step} onChange={onChange} />
      ) : (
        <>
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
        </>
      )}
    </div>
  )
}
