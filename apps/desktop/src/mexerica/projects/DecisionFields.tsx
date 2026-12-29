import { Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { conditionText, replaceOperation } from './decision-values'

import type {
  DecisionCondition,
  DecisionOperation,
  DecisionRevision,
} from '../../../shared/mexerica/project-decisions'

export function DecisionInput({
  label,
  value,
  onChange,
  limit,
  type = 'text',
  disabled,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  limit?: number
  type?: 'text' | 'date'
  disabled?: boolean
}) {
  return (
    <label className="grid min-w-0 gap-1 text-[12px] text-secondary">
      {label}
      <input
        type={type}
        disabled={disabled}
        value={value}
        maxLength={limit}
        className={`${fieldClass} w-full px-2.5 py-1.5`}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

const inputValue = (field: DecisionCondition) =>
  field.kind === 'text' ? field.value : field.value.kind === 'date' ? field.value.date : ''

export function DecisionFields({
  before,
  operations,
  onChange,
}: {
  before?: DecisionRevision
  operations: DecisionOperation[]
  onChange: (operations: DecisionOperation[]) => void
}) {
  const [newLabel, setNewLabel] = useState('')
  const [newValue, setNewValue] = useState('')
  const current = before?.decision?.conditions ?? []
  const added = operations.flatMap((item) =>
    item.action === 'set' && !current.some((field) => field.key === item.condition.key)
      ? [item.condition]
      : [],
  )
  const fields = [...current, ...added]
  const hasDeadline = fields.some((field) => field.kind === 'deadline')
  const changeField = (field: DecisionCondition, value: string) => {
    if (!value && field.kind === 'deadline') {
      onChange(replaceOperation(operations, field.key))

      return
    }
    const original = current.find((item) => item.key === field.key)
    const changed: DecisionCondition =
      field.kind === 'text'
        ? { ...field, value }
        : { ...field, value: { kind: 'date', date: value } }

    onChange(
      replaceOperation(
        operations,
        field.key,
        original && inputValue(original) === value
          ? undefined
          : { action: 'set', condition: changed },
      ),
    )
  }

  return (
    <div className="space-y-2">
      {fields.map((field) => {
        const change = operations.find(
          (item) => (item.action === 'set' ? item.condition.key : item.key) === field.key,
        )
        const value = change?.action === 'set' ? change.condition : field
        const removed = change?.action === 'remove'
        const base = current.some((item) => item.key === field.key)
        const instant = value.kind === 'deadline' && value.value.kind === 'instant'

        return (
          <div key={field.key} className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              {instant && <p className="text-[12px] text-secondary">{conditionText(value)}</p>}
              <DecisionInput
                label={field.label}
                limit={180}
                disabled={removed}
                type={field.kind === 'deadline' ? 'date' : 'text'}
                value={inputValue(value)}
                onChange={(text) => changeField(field, text)}
              />
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={removed}
              onClick={() =>
                onChange(
                  replaceOperation(
                    operations,
                    field.key,
                    removed || !base ? undefined : { action: 'remove', key: field.key },
                  ),
                )
              }
            >
              {removed ? t('Keep') : t('Remove')}
            </Button>
          </div>
        )
      })}
      {!hasDeadline && (
        <DecisionInput
          label={t('Deadline')}
          value=""
          type="date"
          onChange={(date) =>
            changeField(
              {
                key: 'deadline',
                kind: 'deadline',
                label: t('Deadline'),
                value: { kind: 'date', date },
              },
              date,
            )
          }
        />
      )}
      {fields.length < 16 && (
        <div className="flex flex-wrap items-end gap-2">
          <DecisionInput
            label={t('Condition')}
            value={newLabel}
            onChange={setNewLabel}
            limit={48}
          />
          <DecisionInput label={t('Value')} value={newValue} onChange={setNewValue} limit={180} />
          <Button
            variant="secondary"
            size="sm"
            aria-label={t('Add condition')}
            disabled={!newLabel.trim() || !newValue.trim()}
            onClick={() => {
              const key = crypto.randomUUID()

              onChange([
                ...operations,
                {
                  action: 'set',
                  condition: { key, label: newLabel.trim(), kind: 'text', value: newValue.trim() },
                },
              ])
              setNewLabel('')
              setNewValue('')
            }}
          >
            <Plus aria-hidden className="size-4" />
          </Button>
        </div>
      )}
    </div>
  )
}
