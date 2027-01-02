import type { mcpExtrasCopy } from './copy'
import type { SanitizedFormField } from '../../../shared/mexerica/mcp-extras'

export type FieldValues = Record<string, string | boolean | string[]>

export function initialFormValues(fields: SanitizedFormField[]): FieldValues {
  const values: FieldValues = {}

  for (const field of fields) {
    if (field.type === 'boolean') {
      values[field.key] = field.defaultValue ?? false
    } else if (field.type === 'array') {
      values[field.key] = field.defaultValue ?? []
    } else if (field.defaultValue !== undefined) {
      values[field.key] = String(field.defaultValue)
    } else {
      values[field.key] = ''
    }
  }

  return values
}

export function buildValidatedFormPayload(
  fields: SanitizedFormField[],
  values: FieldValues,
  copy: ReturnType<typeof mcpExtrasCopy>,
): { ok: true; content: Record<string, unknown> } | { ok: false; error: string } {
  const content: Record<string, unknown> = {}

  for (const field of fields) {
    const raw = values[field.key]

    if (field.type === 'boolean') {
      content[field.key] = Boolean(raw)
      continue
    }
    if (field.type === 'array') {
      const arr = Array.isArray(raw) ? raw : []

      if (field.required && arr.length === 0) return { ok: false, error: copy.requiredFieldError }
      content[field.key] = arr
      continue
    }
    const str = typeof raw === 'string' ? raw : ''

    if (!str.trim()) {
      if (field.required) return { ok: false, error: copy.requiredFieldError }
      continue
    }
    if (field.type === 'number' || field.type === 'integer') {
      const num = Number(str)

      if (!Number.isFinite(num) || (field.type === 'integer' && !Number.isInteger(num))) {
        return { ok: false, error: copy.invalidNumberError }
      }
      if (field.minimum !== undefined && num < field.minimum) {
        return { ok: false, error: copy.invalidNumberError }
      }
      if (field.maximum !== undefined && num > field.maximum) {
        return { ok: false, error: copy.invalidNumberError }
      }
      content[field.key] = num
      continue
    }
    if (field.type === 'string' && field.options && !field.options.some((o) => o.value === str)) {
      return { ok: false, error: copy.invalidOptionError }
    }
    if (field.type === 'string' && field.format === 'date-time') {
      const parsed = new Date(str)

      if (Number.isNaN(parsed.getTime())) {
        return { ok: false, error: copy.invalidDateTimeError }
      }
      content[field.key] = parsed.toISOString()
      continue
    }
    content[field.key] = str
  }

  return { ok: true, content }
}
