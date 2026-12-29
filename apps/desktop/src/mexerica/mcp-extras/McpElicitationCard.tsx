import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketError } from '../pocket/PocketFacts'

import { mcpExtrasCopy } from './copy'
import { buildValidatedFormPayload, initialFormValues } from './formValidation'

import type { ElicitationCardView, SanitizedFormField } from '../../../shared/mexerica/mcp-extras'
import type { FieldValues } from './formValidation'
import type { FormEvent } from 'react'

function inputTypeFor(field: Extract<SanitizedFormField, { type: 'string' }>): string {
  if (field.format === 'email') return 'email'
  if (field.format === 'uri') return 'url'
  if (field.format === 'date') return 'date'
  if (field.format === 'date-time') return 'datetime-local'

  return 'text'
}

function FormFieldRow({
  field,
  value,
  busy,
  onChange,
  selectPrompt,
}: {
  field: SanitizedFormField
  value: string | boolean | string[]
  busy: boolean
  onChange: (next: string | boolean | string[]) => void
  selectPrompt: string
}) {
  const id = useId()

  if (field.type === 'boolean') {
    return (
      <label htmlFor={id} className="flex items-center gap-2 text-xs text-main">
        <input
          id={id}
          type="checkbox"
          disabled={busy}
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>
          {field.label}
          {field.required ? ' *' : ''}
        </span>
        {field.description && <span className="text-secondary">({field.description})</span>}
      </label>
    )
  }

  if (field.type === 'array') {
    const selected = Array.isArray(value) ? value : []

    return (
      <fieldset className="space-y-1">
        <legend className="text-xs font-medium text-main">
          {field.label}
          {field.required ? ' *' : ''}
        </legend>
        {field.description && <p className="text-[12px] text-secondary">{field.description}</p>}
        <div className="flex flex-wrap gap-2">
          {field.options.map((opt) => {
            const checked = selected.includes(opt.value)

            return (
              <label key={opt.value} className="flex items-center gap-1.5 text-xs text-main">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={checked}
                  onChange={(e) => {
                    onChange(
                      e.target.checked
                        ? [...selected, opt.value]
                        : selected.filter((v) => v !== opt.value),
                    )
                  }}
                />
                <span>{opt.label}</span>
              </label>
            )
          })}
        </div>
      </fieldset>
    )
  }

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-main">
        {field.label}
        {field.required ? ' *' : ''}
      </label>
      {field.description && <p className="text-[12px] text-secondary">{field.description}</p>}
      {field.type === 'string' && field.options ? (
        <AppSelect
          id={id}
          size="sm"
          disabled={busy}
          value={typeof value === 'string' ? value : ''}
          placeholder={selectPrompt}
          options={field.options}
          onValueChange={onChange}
        />
      ) : (
        <input
          id={id}
          type={field.type === 'string' ? inputTypeFor(field) : 'number'}
          step={field.type === 'integer' ? '1' : field.type === 'number' ? 'any' : undefined}
          min={field.type === 'number' || field.type === 'integer' ? field.minimum : undefined}
          max={field.type === 'number' || field.type === 'integer' ? field.maximum : undefined}
          disabled={busy}
          className={`${fieldClass} h-8`}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  )
}

export function McpElicitationCard({
  card,
  more,
  busy,
  onSubmitForm,
  onOpenUrlAndAccept,
  onDecline,
}: {
  card: ElicitationCardView
  more: number
  busy: boolean
  onSubmitForm: (content: Record<string, unknown>) => void
  onOpenUrlAndAccept: (url: string) => void
  onDecline: () => void
}) {
  const copy = mcpExtrasCopy()
  const [values, setValues] = useState<FieldValues>(() =>
    card.mode === 'form' ? initialFormValues(card.fields) : {},
  )
  const [error, setError] = useState<string | null>(null)

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault()
    if (card.mode !== 'form') return
    const result = buildValidatedFormPayload(card.fields, values, copy)

    if (!result.ok) {
      setError(result.error)

      return
    }
    setError(null)
    onSubmitForm(result.content)
  }

  return (
    <PocketCard
      // An outside server asks, not the Agent, so the card has no face.
      agentId={null}
      className="mb-2"
      title={[card.serverName, card.toolName].filter(Boolean).join(' · ')}
      why={copy.externalServerHint}
      note={more > 0 && `+${String(more)} ${copy.moreWaiting}`}
    >
      <p className="mb-3 whitespace-pre-wrap break-words text-[13px] text-main">{card.message}</p>

      {card.mode === 'url' ? (
        <>
          <div className="rounded-lg border border-line-control bg-surface p-2.5 text-xs">
            <p className="font-medium text-main">{card.host}</p>
            <p className="mt-0.5 break-all font-mono text-[11px] text-secondary">{card.url}</p>
            <p className="mt-1 text-[12px] text-secondary">{copy.externalUrlNotice}</p>
          </div>
          <PocketActions>
            <Button
              size="sm"
              type="button"
              disabled={busy}
              onClick={() => onOpenUrlAndAccept(card.url)}
            >
              {copy.openHttpsLink}
            </Button>
            <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={onDecline}>
              {copy.decline}
            </Button>
          </PocketActions>
        </>
      ) : (
        <form onSubmit={handleFormSubmit} className="space-y-2.5">
          {card.fields.map((field) => (
            <FormFieldRow
              key={field.key}
              field={field}
              value={values[field.key] ?? ''}
              busy={busy}
              selectPrompt={copy.selectOption}
              onChange={(next) => {
                setError(null)
                setValues((prev) => ({ ...prev, [field.key]: next }))
              }}
            />
          ))}
          {error && <PocketError>{error}</PocketError>}
          <PocketActions>
            <Button size="sm" type="submit" disabled={busy}>
              {copy.submitForm}
            </Button>
            <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={onDecline}>
              {copy.decline}
            </Button>
          </PocketActions>
        </form>
      )}
    </PocketCard>
  )
}
