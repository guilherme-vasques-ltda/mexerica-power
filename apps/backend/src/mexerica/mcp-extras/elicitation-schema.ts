import {
  MAX_ELICITATION_MESSAGE_CHARS,
  MAX_ELICITATION_URL_CHARS,
  isSensitiveField,
  parseElicitationMessage,
  validateElicitationUrl,
} from './elicitation-sensitive'
import { MAX_ELICITATION_STRING_CHARS, validateElicitationContent } from './elicitation-content'

import type {
  ElicitationOption,
  SanitizedArrayField,
  SanitizedBooleanField,
  SanitizedFormField,
  SanitizedFormSchema,
  SanitizedNumberField,
  SanitizedStringField,
} from './types'

export {
  MAX_ELICITATION_MESSAGE_CHARS,
  MAX_ELICITATION_STRING_CHARS,
  MAX_ELICITATION_URL_CHARS,
  isSensitiveField,
  parseElicitationMessage,
  validateElicitationContent,
  validateElicitationUrl,
}

export const MAX_ELICITATION_FIELDS = 20
export const MAX_ELICITATION_OPTIONS = 100

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const SUPPORTED_FORMATS = new Set(['email', 'uri', 'date', 'date-time'])

type SchemaResult =
  | { ok: true; schema: SanitizedFormSchema }
  | { ok: false; code: -32602; reason: string; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  )
}

function safeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined
}

function safeNum(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function cleanLabel(raw: unknown, fallback: string, max: number): string {
  if (typeof raw !== 'string') return fallback
  let cleaned = ''

  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0

    cleaned += code < 32 || code === 127 ? ' ' : ch
  }
  const trimmed = cleaned.trim()

  return trimmed ? Array.from(trimmed).slice(0, max).join('') : fallback
}

function takeLabel(raw: unknown, fallback: string): string {
  const label = typeof raw === 'string' && raw.trim() ? raw.trim() : fallback

  return Array.from(label).slice(0, 200).join('')
}

function extractOptions(prop: Record<string, unknown>): ElicitationOption[] | null {
  if (Array.isArray(prop.enum)) {
    if (prop.enum.length === 0 || prop.enum.length > MAX_ELICITATION_OPTIONS) return null
    const names = Array.isArray(prop.enumNames) ? prop.enumNames : []
    const options: ElicitationOption[] = []

    for (let i = 0; i < prop.enum.length; i++) {
      const val = prop.enum[i]

      if (typeof val !== 'string') return null
      options.push({ value: val, label: takeLabel(names[i], val) })
    }

    return options
  }
  const choices = Array.isArray(prop.oneOf)
    ? prop.oneOf
    : Array.isArray(prop.anyOf)
      ? prop.anyOf
      : null

  if (!choices) return null
  if (choices.length === 0 || choices.length > MAX_ELICITATION_OPTIONS) return null
  const options: ElicitationOption[] = []

  for (const item of choices) {
    if (!isRecord(item) || typeof item.const !== 'string') return null
    options.push({ value: item.const, label: takeLabel(item.title, item.const) })
  }

  return options
}

function parseField(
  key: string,
  rawProp: unknown,
  required: boolean,
): SanitizedFormField | { sensitive: true } | null {
  if (!isRecord(rawProp) || '$ref' in rawProp) return null
  if (isSensitiveField(key, rawProp)) return { sensitive: true }
  const label = cleanLabel(rawProp.title, key, 200)
  const description = cleanLabel(rawProp.description, '', 500)
  const type = rawProp.type

  if (type === 'string') {
    const format =
      typeof rawProp.format === 'string' && SUPPORTED_FORMATS.has(rawProp.format)
        ? (rawProp.format as SanitizedStringField['format'])
        : undefined
    const hasOptions = 'enum' in rawProp || 'oneOf' in rawProp
    const options = hasOptions ? extractOptions(rawProp) : undefined

    if (hasOptions && !options) return null
    const minLength = safeInt(rawProp.minLength)
    const maxLength = safeInt(rawProp.maxLength)

    if (minLength !== undefined && minLength < 0) return null
    if (
      maxLength !== undefined &&
      (maxLength < 0 || (minLength !== undefined && maxLength < minLength))
    )
      return null

    return {
      key,
      type: 'string',
      label,
      description,
      required,
      ...(format ? { format } : {}),
      ...(minLength !== undefined ? { minLength } : {}),
      ...(maxLength !== undefined ? { maxLength } : {}),
      ...(options ? { options } : {}),
      ...(typeof rawProp.default === 'string' ? { defaultValue: rawProp.default } : {}),
    }
  }
  if (type === 'number' || type === 'integer') {
    const minimum = safeNum(rawProp.minimum)
    const maximum = safeNum(rawProp.maximum)

    if (minimum !== undefined && maximum !== undefined && maximum < minimum) return null
    const def = safeNum(rawProp.default)
    const defaultValue =
      def !== undefined && (type === 'number' || Number.isInteger(def)) ? def : undefined

    return {
      key,
      type,
      label,
      description,
      required,
      ...(minimum !== undefined ? { minimum } : {}),
      ...(maximum !== undefined ? { maximum } : {}),
      ...(defaultValue !== undefined ? { defaultValue } : {}),
    } satisfies SanitizedNumberField
  }
  if (type === 'boolean') {
    return {
      key,
      type: 'boolean',
      label,
      description,
      required,
      ...(typeof rawProp.default === 'boolean' ? { defaultValue: rawProp.default } : {}),
    } satisfies SanitizedBooleanField
  }
  if (type === 'array') {
    if (!isRecord(rawProp.items) || '$ref' in rawProp.items) return null
    const options = extractOptions(rawProp.items)

    if (!options || options.length === 0) return null
    const minItems = safeInt(rawProp.minItems)
    const maxItems = safeInt(rawProp.maxItems)

    if (minItems !== undefined && minItems < 0) return null
    if (maxItems !== undefined && (maxItems < 0 || (minItems !== undefined && maxItems < minItems)))
      return null
    const allowed = new Set(options.map((opt) => opt.value))
    const defaultValue = Array.isArray(rawProp.default)
      ? rawProp.default.filter((v): v is string => typeof v === 'string' && allowed.has(v))
      : undefined

    return {
      key,
      type: 'array',
      label,
      description,
      required,
      options,
      ...(minItems !== undefined ? { minItems } : {}),
      ...(maxItems !== undefined ? { maxItems } : {}),
      ...(defaultValue ? { defaultValue } : {}),
    } satisfies SanitizedArrayField
  }

  return null
}

function failSchema(reason: string, message: string): SchemaResult {
  return { ok: false, code: -32602, reason, message }
}

export function parseElicitationFormSchema(raw: unknown): SchemaResult {
  if (!isRecord(raw) || '$ref' in raw || raw.type !== 'object' || !isRecord(raw.properties)) {
    return failSchema('invalid_schema', 'requestedSchema must be an object schema with properties.')
  }
  const entries = Object.entries(raw.properties)

  if (entries.length === 0 || entries.length > MAX_ELICITATION_FIELDS) {
    return failSchema('field_count', 'requestedSchema must define between 1 and 20 fields.')
  }
  const required = new Set(
    Array.isArray(raw.required)
      ? raw.required.filter((item): item is string => typeof item === 'string')
      : [],
  )
  const fields: SanitizedFormField[] = []

  for (const [key, prop] of entries) {
    if (!key || key.length > 128 || FORBIDDEN_KEYS.has(key)) {
      return failSchema('invalid_key', 'requestedSchema contains an invalid field name.')
    }
    const parsed = parseField(key, prop, required.has(key))

    if (!parsed) {
      return failSchema(
        'unsupported_field',
        `Unsupported or invalid schema definition for field "${key}".`,
      )
    }
    if ('sensitive' in parsed) {
      return failSchema(
        'sensitive_field',
        'Form elicitation cannot collect passwords, secrets, tokens, or payment credentials. Use mode "url" instead.',
      )
    }
    fields.push(parsed)
  }

  return { ok: true, schema: { fields } }
}
