import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'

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
        {field.description && <span className="text-tertiary">({field.description})</span>}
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
        {field.description && <p className="text-[11px] text-tertiary">{field.description}</p>}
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
      {field.description && <p className="text-[11px] text-tertiary">{field.description}</p>}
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
    <section
      role="group"
      aria-label={copy.elicitationTitle}
      className="mb-2 space-y-2.5 rounded-xl border border-warning/40 bg-surface-raised p-3 text-sm shadow-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium text-main">
          {card.serverName}
          {card.toolName ? ` · ${card.toolName}` : ''}
        </p>
        {more > 0 && (
          <span className="text-[11px] text-tertiary">
            +{more} {copy.moreWaiting}
          </span>
        )}
      </div>
      <p className="text-xs text-tertiary">{copy.externalServerHint}</p>
      <p className="whitespace-pre-wrap text-sm text-main">{card.message}</p>

      {card.mode === 'url' ? (
        <div className="space-y-2">
          <div className="rounded-lg border border-subtle bg-surface-sunken p-2.5 text-xs">
            <p className="font-medium text-main">{card.host}</p>
            <p className="mt-0.5 break-all font-mono text-[11px] text-secondary">{card.url}</p>
            <p className="mt-1 text-[11px] text-tertiary">{copy.externalUrlNotice}</p>
          </div>
          <div className="flex gap-2">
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
          </div>
        </div>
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
          {error && (
            <p role="alert" className="text-xs text-error">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={busy}>
              {copy.submitForm}
            </Button>
            <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={onDecline}>
              {copy.decline}
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
