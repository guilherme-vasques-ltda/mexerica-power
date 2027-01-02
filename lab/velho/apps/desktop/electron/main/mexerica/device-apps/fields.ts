// The field checks of the device-apps protocol v1: each returns the value the helper gets, or
// throws `invalid`. Texts are cut, never refused, at the protocol's length.

import { CallError, MAX_LIMIT, MAX_TEXT } from './protocol.ts'

const MAX_ID = 512
const MAX_IDS = 100

export type Field = (value: unknown, name: string) => unknown

export const invalid = (message: string) => new CallError('invalid', message)

const ISO_START = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u
const ISO_ZONE = /(?:Z|[+-]\d{2}:?\d{2})$/u

const cut = (text: string) => {
  const chars = Array.from(text)

  return chars.length > MAX_TEXT ? chars.slice(0, MAX_TEXT).join('') : text
}

export const text =
  (required: boolean): Field =>
  (value, name) => {
    if (typeof value !== 'string') throw invalid(`${name} must be a string`)
    if (required && value.trim() === '') throw invalid(`${name} is empty`)

    return cut(value)
  }

export const id: Field = (value, name) => {
  if (typeof value !== 'string' || value === '' || value.length > MAX_ID)
    throw invalid(`${name} is not an id`)

  return value
}

const KEY = /^[\w-]{8,100}$/u

/** The idempotency key every write carries, set by the server. */
export const writeKey: Field = (value, name) => {
  if (typeof value !== 'string' || !KEY.test(value)) throw invalid(`${name} is not a key`)

  return value
}

export const ids: Field = (value, name) => {
  if (!Array.isArray(value) || value.length > MAX_IDS) throw invalid(`${name} is not a list of ids`)

  return value.map((item) => id(item, name))
}

export const date: Field = (value, name) => {
  if (
    typeof value !== 'string' ||
    !ISO_START.test(value) ||
    !ISO_ZONE.test(value) ||
    Number.isNaN(Date.parse(value))
  )
    throw invalid(`${name} is not an ISO 8601 date with a time zone`)

  return value
}

export const bool: Field = (value, name) => {
  if (typeof value !== 'boolean') throw invalid(`${name} must be a boolean`)

  return value
}

export const int =
  (min: number, max: number): Field =>
  (value, name) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
      throw invalid(`${name} must be an integer from ${String(min)} to ${String(max)}`)

    return value
  }

/** Besides the name, a contact search reads only these: never photos, notes, birthdays or addresses. */
const CONTACT_FIELDS = new Set(['phones', 'emails', 'organization'])

export const contactFields: Field = (value, name) => {
  if (!Array.isArray(value) || value.some((item) => !CONTACT_FIELDS.has(item as string)))
    throw invalid(`${name} names an unknown field`)

  return [...new Set(value as string[])]
}

export const expected =
  (fields: Record<string, Field>): Field =>
  (value, name) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      throw invalid(`${name} must be an object`)

    return pick(value as Record<string, unknown>, fields, Object.keys(fields), name)
  }

export type Spec = {
  fields: Record<string, Field>
  required?: string[]
  check?: (args: Record<string, unknown>) => void
}

export const limit = int(1, MAX_LIMIT)

export function pick(
  args: Record<string, unknown>,
  fields: Record<string, Field>,
  required: string[],
  prefix?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}

  for (const [name, field] of Object.entries(fields)) {
    const label = prefix ? `${prefix}.${name}` : name

    if (args[name] === undefined || args[name] === null) {
      if (required.includes(name)) throw invalid(`${label} is required`)
      continue
    }
    out[name] = field(args[name], label)
  }

  return out
}
