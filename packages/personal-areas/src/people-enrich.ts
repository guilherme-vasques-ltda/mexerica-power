import type { NamedDate, PersonFields } from './people.ts'

export type PersonEnrichCandidate = {
  relation?: string
  contact?: string
  notes?: string
  dates?: readonly NamedDate[]
}

export type PersonEnrichResult = {
  fields: PersonFields
  filledKeys: ('relation' | 'contact' | 'notes' | 'dates')[]
}

const MAX_DATES = 20

const sameDate = (a: NamedDate, b: NamedDate) =>
  a.label.trim().toLowerCase() === b.label.trim().toLowerCase() &&
  a.month === b.month &&
  a.day === b.day

const fold = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

const wordsOf = (value: string) =>
  fold(value)
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)

/**
 * Merges candidate contact details into a person record by filling ONLY empty fields.
 * Never overwrites a value the user already typed.
 */
export function mergeEmptyPersonFields(
  existing: PersonFields,
  candidate: PersonEnrichCandidate,
): PersonEnrichResult {
  const filledKeys: PersonEnrichResult['filledKeys'] = []
  let relation = existing.relation
  let contact = existing.contact
  let notes = existing.notes
  const dates = [...existing.dates]

  if (!relation.trim() && candidate.relation?.trim()) {
    relation = candidate.relation.trim().slice(0, 60)
    filledKeys.push('relation')
  }
  if (!(contact ?? '').trim() && candidate.contact?.trim()) {
    contact = candidate.contact.trim().slice(0, 200)
    filledKeys.push('contact')
  }
  if (!notes.trim() && candidate.notes?.trim()) {
    notes = candidate.notes.trim().slice(0, 4_000)
    filledKeys.push('notes')
  }
  if (candidate.dates && candidate.dates.length > 0) {
    let addedDate = false

    for (const incoming of candidate.dates) {
      if (dates.length >= MAX_DATES) break
      if (dates.some((current) => sameDate(current, incoming))) continue
      dates.push(incoming)
      addedDate = true
    }
    if (addedDate) filledKeys.push('dates')
  }

  return {
    fields: {
      ...existing,
      relation,
      ...(contact !== undefined ? { contact } : {}),
      notes,
      dates,
    },
    filledKeys,
  }
}

function isValidEmailToken(raw: string): boolean {
  if (raw.length < 6 || raw.length > 254) return false
  const atIndex = raw.indexOf('@')

  if (atIndex <= 0 || atIndex !== raw.lastIndexOf('@')) return false
  const local = raw.slice(0, atIndex)
  const domain = raw.slice(atIndex + 1)

  if (local.length > 64 || domain.length < 4 || domain.startsWith('.') || domain.endsWith('.')) {
    return false
  }
  const dotIndex = domain.lastIndexOf('.')

  if (dotIndex <= 0 || domain.length - dotIndex - 1 < 2) return false
  for (let i = 0; i < local.length; i += 1) {
    const ch = local.charCodeAt(i)
    const ok =
      (ch >= 97 && ch <= 122) ||
      (ch >= 48 && ch <= 57) ||
      ch === 46 ||
      ch === 95 ||
      ch === 37 ||
      ch === 43 ||
      ch === 45

    if (!ok) return false
  }
  for (let i = 0; i < domain.length; i += 1) {
    const ch = domain.charCodeAt(i)
    const ok = (ch >= 97 && ch <= 122) || (ch >= 48 && ch <= 57) || ch === 46 || ch === 45

    if (!ok) return false
  }
  const tld = domain.slice(dotIndex + 1)

  for (let i = 0; i < tld.length; i += 1) {
    const ch = tld.charCodeAt(i)

    if (ch < 97 || ch > 122) return false
  }

  return true
}

/** Linear email extractor free of backtracking regex (safe on uncontrolled note text). */
function extractEmails(text: string): string[] {
  const lower = text.toLowerCase()
  const results: string[] = []
  let start = 0

  for (let i = 0; i <= lower.length; i += 1) {
    const ch = i < lower.length ? lower.charCodeAt(i) : 32
    const isDelim =
      ch <= 32 ||
      ch === 60 ||
      ch === 62 ||
      ch === 40 ||
      ch === 41 ||
      ch === 44 ||
      ch === 59 ||
      ch === 58 ||
      ch === 34 ||
      ch === 39 ||
      ch === 91 ||
      ch === 93 ||
      ch === 123 ||
      ch === 125 ||
      ch === 124

    if (!isDelim) continue
    if (i > start) {
      let candidate = lower.slice(start, i)

      while (candidate.endsWith('.') || candidate.endsWith('-')) {
        candidate = candidate.slice(0, -1)
      }
      if (candidate.includes('@') && isValidEmailToken(candidate)) {
        results.push(candidate)
      }
    }
    start = i + 1
  }

  return results
}

/**
 * Finds a likely email address for `personName` inside the user's own notes (e.g. meeting
 * notes referencing the attendee). Uses whole-word matching so "Ana" never matches
 * "mariana@..." or "banana". Pure and local — sends nothing outside the app.
 */
export function extractContactHintFromNotes(
  personName: string,
  noteTexts: readonly string[],
): string | undefined {
  const tokens = wordsOf(personName).filter((token) => token.length >= 2)

  if (tokens.length === 0) return undefined
  const first = tokens[0]!
  const last = tokens.length >= 2 ? tokens.at(-1)! : undefined

  for (const text of noteTexts) {
    const textWords = new Set(wordsOf(text))

    if (!tokens.every((token) => textWords.has(token))) continue
    const matches = extractEmails(text)

    if (matches.length === 0) continue
    for (const email of matches) {
      const localPart = email.split('@')[0] ?? ''
      const localParts = wordsOf(localPart)
      const matchesFirst = localParts.includes(first)
      const matchesLast = last ? localParts.includes(last) : false

      if (matchesFirst && (!last || matchesLast || localParts.length === 1)) {
        return email
      }
    }
    if (tokens.length >= 2 && matches.length === 1) {
      return matches[0]!
    }
  }

  return undefined
}
