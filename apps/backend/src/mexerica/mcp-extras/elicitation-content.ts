import { MAX_ELICITATION_URL_CHARS } from './elicitation-sensitive'

import type { SanitizedFormField, SanitizedFormSchema, SanitizedStringField } from './types'

export const MAX_ELICITATION_STRING_CHARS = 4000

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/u
const DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:[Zz]|[+-]\d{2}:\d{2})$/u

function isValidEmail(value: string): boolean {
  if (value.length > 320 || /\s/u.test(value)) return false
  const at = value.indexOf('@')

  if (at <= 0 || at !== value.lastIndexOf('@')) return false
  const domain = value.slice(at + 1)
  const dot = domain.lastIndexOf('.')

  return dot > 0 && dot <= domain.length - 3 && !domain.startsWith('.') && !domain.endsWith('.')
}

type ContentResult =
  | { ok: true; content: Record<string, unknown> }
  | { ok: false; field: string; problem: string; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  )
}

function isValidCalendarDate(yearStr: string, monthStr: string, dayStr: string): boolean {
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)

  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const d = new Date(Date.UTC(year, month - 1, day))

  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
}

function validStringFormat(
  format: NonNullable<SanitizedStringField['format']>,
  value: string,
): boolean {
  if (format === 'email') return isValidEmail(value)
  if (format === 'uri') return value.length <= MAX_ELICITATION_URL_CHARS && URL.canParse(value)
  if (format === 'date') {
    const m = DATE_RE.exec(value)

    return m !== null && isValidCalendarDate(m[1]!, m[2]!, m[3]!)
  }
  const m = DATETIME_RE.exec(value)

  if (!m || !isValidCalendarDate(m[1]!, m[2]!, m[3]!)) return false
  const hour = Number(m[4])
  const minute = Number(m[5])
  const second = Number(m[6])

  return hour <= 23 && minute <= 59 && second <= 59
}

function validateStringField(
  field: SanitizedStringField,
  value: unknown,
): { ok: true; value: string } | { ok: false; problem: string; message: string } {
  if (typeof value !== 'string')
    return { ok: false, problem: 'invalid_type', message: 'Expected string' }
  const len = Array.from(value).length

  if (len > MAX_ELICITATION_STRING_CHARS) {
    return { ok: false, problem: 'too_long', message: 'Value is too long' }
  }
  if (field.required && len === 0 && (field.minLength === undefined || field.minLength > 0)) {
    return { ok: false, problem: 'empty', message: 'Field is required' }
  }
  if (field.minLength !== undefined && len < field.minLength) {
    return { ok: false, problem: 'too_short', message: 'Value is shorter than minLength' }
  }
  if (field.maxLength !== undefined && len > field.maxLength) {
    return { ok: false, problem: 'too_long', message: 'Value exceeds maxLength' }
  }
  if (field.options && !field.options.some((opt) => opt.value === value)) {
    return { ok: false, problem: 'invalid_option', message: 'Value is not an allowed option' }
  }
  if (field.format && value.length > 0 && !validStringFormat(field.format, value)) {
    return { ok: false, problem: 'invalid_format', message: `Invalid ${field.format} format` }
  }

  return { ok: true, value }
}

function validateArrayField(
  field: Extract<SanitizedFormField, { type: 'array' }>,
  value: unknown,
): { ok: true; value: string[] } | { ok: false; problem: string; message: string } {
  if (!Array.isArray(value)) {
    return { ok: false, problem: 'invalid_type', message: 'Expected array' }
  }
  const allowed = new Set(field.options.map((opt) => opt.value))
  const unique: string[] = []

  for (const item of value) {
    if (typeof item !== 'string' || !allowed.has(item)) {
      return { ok: false, problem: 'invalid_option', message: 'Invalid option in array' }
    }
    if (!unique.includes(item)) unique.push(item)
  }
  if (
    field.required &&
    unique.length === 0 &&
    (field.minItems === undefined || field.minItems > 0)
  ) {
    return { ok: false, problem: 'empty', message: 'Select at least one option' }
  }
  if (field.minItems !== undefined && unique.length < field.minItems) {
    return { ok: false, problem: 'too_few', message: 'Too few items selected' }
  }
  if (field.maxItems !== undefined && unique.length > field.maxItems) {
    return { ok: false, problem: 'too_many', message: 'Too many items selected' }
  }

  return { ok: true, value: unique }
}

function validateFieldValue(
  field: SanitizedFormField,
  value: unknown,
): { ok: true; value: unknown } | { ok: false; problem: string; message: string } {
  switch (field.type) {
    case 'string':
      return validateStringField(field, value)
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { ok: false, problem: 'invalid_type', message: 'Expected number' }
      }
      if (field.type === 'integer' && !Number.isInteger(value)) {
        return { ok: false, problem: 'invalid_type', message: 'Expected integer' }
      }
      if (field.minimum !== undefined && value < field.minimum) {
        return { ok: false, problem: 'out_of_range', message: 'Below minimum' }
      }
      if (field.maximum !== undefined && value > field.maximum) {
        return { ok: false, problem: 'out_of_range', message: 'Above maximum' }
      }

      return { ok: true, value }
    }
    case 'boolean':
      return typeof value === 'boolean'
        ? { ok: true, value }
        : { ok: false, problem: 'invalid_type', message: 'Expected boolean' }
    case 'array':
      return validateArrayField(field, value)
  }
}

export function validateElicitationContent(
  schema: SanitizedFormSchema,
  rawContent: unknown,
): ContentResult {
  if (!isRecord(rawContent)) {
    return {
      ok: false,
      field: '',
      problem: 'invalid_content',
      message: 'Content must be an object',
    }
  }
  const out: Record<string, unknown> = {}

  for (const field of schema.fields) {
    const rawValue = Object.hasOwn(rawContent, field.key) ? rawContent[field.key] : undefined

    if (rawValue === undefined) {
      if (field.required) {
        return {
          ok: false,
          field: field.key,
          problem: 'empty',
          message: `${field.label} is required`,
        }
      }
      continue
    }
    const checked = validateFieldValue(field, rawValue)

    if (!checked.ok) {
      return { ok: false, field: field.key, problem: checked.problem, message: checked.message }
    }
    out[field.key] = checked.value
  }

  return { ok: true, content: out }
}
