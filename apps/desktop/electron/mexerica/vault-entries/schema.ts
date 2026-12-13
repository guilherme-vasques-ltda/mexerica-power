// The typed Vault entry (MEP-561): what one item holds inside its encrypted body, the same for
// Desktop, iOS, Android and the CLI. vectors.json pins the rules for every client. Nothing here
// stores, encrypts or sends an entry yet; the feature stays off until the storage lands.
//
// A field is either `bot` (shown on the person's devices and, once the item is shared with a
// computer, the label a Bot sees: the site's origin, the login, the username) or `masked` (never
// sent to the AI, shown only when the person reveals that one field). Owner's decision 13/12/2026.
//
// The alias, when the person sets one, is the name a Bot sees for the item (owner's decision): it
// is in botLabel, and the screens that create or edit an entry say so next to it ("this name is
// shown to the Bot"). The title never leaves the person's devices.
//
// `v` is 2: an item saved before typed entries holds a bare value (format 1, "legacy"), so a body
// that says v 2 is a typed entry and nothing else. A legacy value that happens to be JSON, even
// one with a `v`, is never read as an entry.

import { checkFile } from './file.ts'
import { siteOrigin } from './site.ts'

import type { FileRef } from './file.ts'

export { FILE_MIMES, MAX_FILE_BYTES } from './file.ts'
export type { FileRef } from './file.ts'

export const ENTRY_VERSION = 2
export const MAX_ENTRY_BYTES = 64 * 1024

export const ENTRY_TYPES = ['site', 'api_key', 'login', 'document', 'identity', 'note'] as const
export type EntryType = (typeof ENTRY_TYPES)[number]

export type Visibility = 'bot' | 'masked'
type Kind = 'text' | 'secret' | 'multiline' | 'origin' | 'date' | 'phone'
export type FieldSpec = { id: string; visibility: Visibility; kind: Kind; required: boolean }

const f = (id: string, visibility: Visibility, kind: Kind, required = false): FieldSpec => ({
  id,
  visibility,
  kind,
  required,
})

export const FIELDS: Record<EntryType, readonly FieldSpec[]> = {
  site: [
    f('site', 'bot', 'origin', true),
    f('login', 'bot', 'text', true),
    f('password', 'masked', 'secret', true),
  ],
  api_key: [f('key', 'masked', 'secret', true)],
  login: [f('username', 'bot', 'text', true), f('password', 'masked', 'secret', true)],
  document: [
    f('category', 'masked', 'text'),
    f('number', 'masked', 'text'),
    f('issuer', 'masked', 'text'),
    f('issued', 'masked', 'date'),
    f('expires', 'masked', 'date'),
  ],
  identity: [
    f('fullName', 'masked', 'text', true),
    f('gender', 'masked', 'text'),
    f('birthDate', 'masked', 'date'),
    f('occupation', 'masked', 'text'),
    f('workAddress', 'masked', 'multiline'),
    f('homeAddress', 'masked', 'multiline'),
    f('workPhone', 'masked', 'phone'),
    f('mainPhone', 'masked', 'phone'),
  ],
  note: [f('text', 'masked', 'multiline', true)],
}

export type Entry = {
  v: typeof ENTRY_VERSION
  type: EntryType
  title: string
  alias?: string
  fields: Partial<Record<string, string>>
  file?: FileRef
}

export type EntryError = { field: string; code: string }
export type Checked = { ok: true; entry: Entry } | { ok: false; errors: EntryError[] }

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
// eslint-disable-next-line no-control-regex
const CONTROL_OR_NEWLINE = /[\u0000-\u001F\u007F]/
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const PHONE = /^\+?[\d\s().-]{3,30}(?:\s*(?:x|ext\.?|ramal)\s*\d{1,6})?$/i

const ENTRY_KEYS = new Set(['v', 'type', 'title', 'alias', 'fields', 'file'])
// A lone UTF-16 surrogate has no UTF-8 form: Swift and Kotlin could not hold the same text.
const LONE_SURROGATE = /[\uD800-\uDFFF]/u

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The text an entry is measured by: at most 64 KiB of its UTF-8 bytes. Keys in the order of Entry
 * and FIELDS, no whitespace, strings escaped only for `"`, `\` and U+0000 to U+001F, as
 * JSON.stringify does. vectors.json spells the same rule for the other clients.
 */
export function canonicalJson(entry: Entry): string {
  return JSON.stringify(entry)
}

function realDate(value: string): boolean {
  const match = DATE.exec(value)

  if (!match) return false
  const [y, m, d] = match.slice(1).map(Number) as [number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))

  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

type FieldResult = { value: string } | { error: string }

function checkField(spec: FieldSpec, raw: string, today: string): FieldResult {
  const value = raw.trim()

  switch (spec.kind) {
    case 'secret':
      return { value: raw }
    case 'origin': {
      const origin = siteOrigin(raw)

      return origin ? { value: origin } : { error: 'invalid_site' }
    }
    case 'date':
      if (!realDate(value)) return { error: 'invalid_date' }
      if (spec.id === 'birthDate' && value > today) return { error: 'future_date' }

      return { value }
    case 'phone':
      return PHONE.test(value) ? { value } : { error: 'invalid_phone' }
    case 'multiline':
      return CONTROL.test(raw) ? { error: 'control_character' } : { value: raw.normalize('NFC') }
    case 'text':
      return CONTROL_OR_NEWLINE.test(value)
        ? { error: 'control_character' }
        : { value: value.normalize('NFC') }
  }
}

/** Code points, the same count Swift's unicodeScalars and Kotlin's codePointCount give. */
const length = (text: string) => Array.from(text).length

/** A one-line label: the title (required) or the alias (optional when absent). */
function labelError(value: string, max: number): string | null {
  if (value.length === 0) return 'required'
  if (length(value) > max) return 'too_long'

  return CONTROL_OR_NEWLINE.test(value) ? 'control_character' : null
}

function checkLabel(field: string, input: unknown, max: number, errors: EntryError[]) {
  if (typeof input === 'string' && LONE_SURROGATE.test(input)) {
    errors.push({ field, code: 'invalid_text' })

    return
  }
  const value = typeof input === 'string' ? input.normalize('NFC').trim() : ''
  const code = labelError(value, max)

  if (code) errors.push({ field, code })

  return code ? undefined : value
}

function checkAlias(type: EntryType, input: unknown, errors: EntryError[]) {
  if (type === 'note' && input !== undefined) errors.push({ field: 'alias', code: 'not_allowed' })

  return type === 'note' || input === undefined ? undefined : checkLabel('alias', input, 50, errors)
}

function checkOne(spec: FieldSpec, raw: unknown, today: string): FieldResult | null {
  // An empty or blank field is an absent one, whatever its kind: a form sends every field.
  if (raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return null
  if (typeof raw === 'string' && LONE_SURROGATE.test(raw)) return { error: 'invalid_text' }
  const checked = typeof raw === 'string' ? checkField(spec, raw, today) : { error: 'not_a_string' }

  return 'value' in checked && checked.value.trim().length === 0 ? null : checked
}

function checkFields(type: EntryType, input: unknown, today: string, errors: EntryError[]) {
  const specs = FIELDS[type]
  const given = isRecord(input) ? input : {}
  const fields: Partial<Record<string, string>> = {}

  if (!isRecord(input)) errors.push({ field: 'fields', code: 'not_an_object' })
  for (const id of Object.keys(given))
    if (!specs.some((spec) => spec.id === id)) errors.push({ field: id, code: 'unknown_field' })
  for (const spec of specs) {
    const checked = checkOne(spec, given[spec.id], today)

    if (!checked) {
      if (spec.required) errors.push({ field: spec.id, code: 'required' })
    } else if ('error' in checked) errors.push({ field: spec.id, code: checked.error })
    else fields[spec.id] = checked.value
  }
  const { issued, expires } = fields

  if (type === 'document' && issued && expires && expires < issued)
    errors.push({ field: 'expires', code: 'before_issued' })

  return fields
}

function checkDocumentFile(type: EntryType, input: unknown, errors: EntryError[]) {
  if (type !== 'document') {
    if (input !== undefined) errors.push({ field: 'file', code: 'not_allowed' })

    return
  }
  const file = checkFile(input)

  if (!file) errors.push({ field: 'file', code: input === undefined ? 'required' : 'invalid_file' })

  return file ?? undefined
}

const refused = (field: string, code: string): Checked => ({ ok: false, errors: [{ field, code }] })

/**
 * Checks and normalises an entry as a client is about to seal it, or has just opened it.
 * `today` (YYYY-MM-DD) bounds a birth date. Unknown types, versions and fields are refused,
 * never guessed: a newer client's entry is shown as unavailable, not rewritten.
 */
export function checkEntry(input: unknown, today: string): Checked {
  if (!isRecord(input)) return refused('', 'not_an_entry')
  if (input.v !== ENTRY_VERSION) return refused('v', 'unknown_version')
  const type = input.type as EntryType

  if (!(ENTRY_TYPES as readonly unknown[]).includes(type)) return refused('type', 'unknown_type')
  const errors: EntryError[] = Object.keys(input)
    .filter((key) => !ENTRY_KEYS.has(key))
    .map((field) => ({ field, code: 'unknown_field' }))
  const title = checkLabel('title', input.title, 80, errors)
  const alias = checkAlias(type, input.alias, errors)
  const fields = checkFields(type, input.fields, today, errors)
  const file = checkDocumentFile(type, input.file, errors)

  if (errors.length || title === undefined) return { ok: false, errors }
  const entry: Entry = {
    v: ENTRY_VERSION,
    type,
    title,
    ...(alias === undefined ? {} : { alias }),
    fields,
    ...(file ? { file } : {}),
  }

  if (Buffer.byteLength(canonicalJson(entry), 'utf8') > MAX_ENTRY_BYTES)
    return refused('', 'too_large')

  return { ok: true, entry }
}

/** What a Bot may see of an entry shared with its computer: never a masked field (1c). */
export function botLabel(entry: Entry): {
  type: EntryType
  alias?: string
  fields: Record<string, string>
} {
  const fields: Record<string, string> = {}

  for (const spec of FIELDS[entry.type]) {
    const value = entry.fields[spec.id]

    if (spec.visibility === 'bot' && value !== undefined) fields[spec.id] = value
  }

  return { type: entry.type, ...(entry.alias === undefined ? {} : { alias: entry.alias }), fields }
}

/** The masked values of an entry, each to be masked on its own wherever a Bot's output goes. */
export function maskedValues(entry: Entry): { field: string; value: string }[] {
  return FIELDS[entry.type].flatMap((spec) => {
    const value = entry.fields[spec.id]

    return spec.visibility === 'masked' && value !== undefined ? [{ field: spec.id, value }] : []
  })
}
