// Read a contact through the same private People access as the contact list.
import { AppError } from '@/lib/errors'
import { escapeRegExp } from '@/lib/identity/shared'

import { foldTextWithMap } from '../search/snippet'

import { DATA_NOTE, MAX_LISTED, page } from './run-shared'
import { contactMatcher } from './same-person'
import { secretIn } from './secrets'

import type { Run } from './run-shared'
import type { Person } from '../personal-people/model'

const HISTORY_SHOWN = 3
const NOTE_EXCERPT_CHARS = 480

const identity = ({ id, name, relation }: Person) => ({
  id,
  name,
  ...(relation ? { relation } : {}),
})

// History and note excerpts require a confirmed id plus a topic, even for one result.
export function personView(person: Person) {
  return {
    ...identity(person),
    ...(person.contact ? { contact: person.contact } : {}),
  }
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/gu, '')

// First keep the phrase intact. A short topic such as “prazo 104” may have words in
// between, but every term must occur in the same passage, including the exact number.
function topicMatch(topic: string) {
  const phrase = fold(topic)
  // Keep literal matching inside scripts that normally omit spaces between words.
  const joined = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(
    phrase,
  )
  const literal = joined
    ? new RegExp(escapeRegExp(phrase), 'u')
    : new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(phrase)}(?![\\p{L}\\p{N}])`, 'u')
  const words = [...new Set(phrase.split(/\s+/u))]
  const short =
    words.length >= 2 && words.length <= 6 && words.every((word) => /^[\p{L}\p{N}]+$/u.test(word))

  return (text: string) => {
    if (!phrase || !/[\p{L}\p{N}]/u.test(phrase)) return -1
    const exact = text.search(literal)

    if (exact >= 0 || !short) return exact
    for (const sentence of text.matchAll(/[^.!?;\n]+/gu)) {
      const hits = new Map<string, number>()

      for (const match of sentence[0].matchAll(/[\p{L}\p{N}]+/gu)) {
        if (!words.includes(match[0])) continue
        hits.set(match[0], match.index)
        const first = Math.min(...hits.values())

        if (hits.size === words.length && match.index - first <= 120) return sentence.index + first
      }
    }

    return -1
  }
}

function relevantExcerpt(value: string, sought: ReturnType<typeof topicMatch>) {
  const text = value.normalize('NFC')
  const { folded, startMap } = foldTextWithMap(text)
  const offset = startMap[sought(folded)]

  if (offset === undefined) return
  const chars = Array.from(text)
  const before = Array.from(text.slice(0, offset)).length
  const start = Math.max(0, before - NOTE_EXCERPT_CHARS / 2)
  const end = start + NOTE_EXCERPT_CHARS

  return {
    text: chars.slice(start, end).join(''),
    clipped: start > 0 || end < chars.length,
  }
}

/** Query one known contact and return excerpts only. Timestamp-less notes stay separate. */
async function aboutPerson(person: Person, topic: string, open: string) {
  const sought = topicMatch(topic)
  const notes = relevantExcerpt(person.notes, sought)
  const log = (person.log ?? [])
    .filter(({ text }) => sought(fold(text)) >= 0)
    .sort((a, b) => b.at.localeCompare(a.at))
  const nearby = log.slice(0, HISTORY_SHOWN)
  // Check the whole matching entry so clipping cannot expose part of a password or key.
  const hideNotes = Boolean(notes && (await secretIn([person.notes])))
  const history = await Promise.all(
    nearby.map(async ({ at, text }) => ((await secretIn([text])) ? null : { at, text })),
  )
  const entries = history.filter((entry) => entry !== null)

  return {
    note: `${DATA_NOTE} Cite People and date if known. Use a clear revision of the same agreement. Ask if conflicting or unclear. Incomplete ≠ absent.`,
    person: identity(person),
    ...(!log.length && !hideNotes
      ? {
          hint: notes
            ? 'Only an undated note matched. If the deal detail is missing, use the same id once with a distinct project code or deal name from the note as topic. Otherwise stop.'
            : 'No match on this topic. Try the deal name once if different.',
        }
      : {}),
    source: { area: 'people', open },
    ...(notes && !hideNotes ? { notes } : {}),
    history: entries,
    incomplete:
      notes?.clipped === true ||
      hideNotes ||
      history.length < log.length ||
      entries.length < nearby.length,
  }
}

export const findPeople: Run = async (owner, data, store) => {
  const { people } = await store.people.snapshot(owner)
  const { id, topic, query } = data as { id?: string; topic?: string; query?: string }

  if (id && topic) {
    const person = people.find((row) => row.id === id)

    if (!person) throw new AppError(404, 'not_found', 'Find this contact again before reading it.')

    return aboutPerson(person, topic, page(owner, 'people'))
  }
  const phrase = fold(query ?? '')
  const contact = query && contactMatcher(query)
  const matches = !query
    ? people
    : people.filter((person) => {
        if (contact) return contact(person)

        return (
          Boolean(phrase) &&
          [
            person.name,
            person.relation,
            person.contact,
            person.notes,
            ...(person.log ?? []).map((line) => line.text),
          ].some((field) => field && fold(field).includes(phrase))
        )
      })

  // Searching a full name can also match a different person's historical notes.
  // Keep all matching names (including homonyms) and never use notes to break a tie.
  const names =
    !contact && /\S\s+\S/u.test(phrase)
      ? matches.filter((row) => (' ' + fold(row.name) + ' ').includes(' ' + phrase + ' '))
      : []
  const found = names.length ? names : matches
  const partialName = names.length && !names.some((row) => fold(row.name) === phrase)
  const ambiguous = Boolean(query && found.length > 1)
  const listed = found.slice(0, MAX_LISTED)

  return {
    note:
      query && found.length === 1
        ? `${DATA_NOTE} For agreements use this id + topic next, without query. Pick a distinctive deal name, never a field like amount.`
        : DATA_NOTE,
    people: listed.map(query && !ambiguous && !partialName ? personView : identity),
    more: found.length > MAX_LISTED,
    ...(ambiguous
      ? {
          ambiguous:
            'Stop. Ask which person using non-sensitive cues. Do not reveal addresses or phone numbers. Never guess from other sources.',
        }
      : {}),
  }
}
