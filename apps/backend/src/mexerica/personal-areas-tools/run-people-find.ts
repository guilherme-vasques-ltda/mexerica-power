// Read a contact through the same private People access as the contact list.
import { AppError } from '@/lib/errors'
import { escapeRegExp } from '@/lib/identity/shared'

import { DATA_NOTE, matches, MAX_LISTED, page } from './run-shared'
import { detailsMatch } from './same-person'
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

/** Enough to recognize the person and edit existing details. */
export function personView(person: Person) {
  const { contact, notes, log } = person

  return {
    ...identity(person),
    ...(contact ? { contact } : {}),
    ...(notes ? { notes: notes.slice(0, 280) } : {}),
    ...(log?.length
      ? {
          history: log.slice(-HISTORY_SHOWN).map(({ at, text }) => ({ at: at.slice(0, 10), text })),
        }
      : {}),
  }
}

function relevantExcerpt(value: string, sought: RegExp) {
  const text = value.normalize('NFC')
  const match = sought.exec(text)

  if (!match) return
  const chars = Array.from(text)
  const before = Array.from(text.slice(0, match.index)).length
  const start = Math.max(0, before - Math.floor((NOTE_EXCERPT_CHARS - match[0].length) / 2))
  const end = start + NOTE_EXCERPT_CHARS

  return {
    text: chars.slice(start, end).join(''),
    clipped: start > 0 || end < chars.length,
  }
}

/** Query one known contact and return excerpts only. Timestamp-less notes stay separate. */
async function aboutPerson(person: Person, topic: string, open: string) {
  const sought = new RegExp(escapeRegExp(topic.normalize('NFC')), 'iu')
  const notes = relevantExcerpt(person.notes, sought)
  const log = (person.log ?? [])
    .filter(({ text }) => sought.test(text.normalize('NFC')))
    .sort((a, b) => b.at.localeCompare(a.at))
  const nearby = log.slice(0, HISTORY_SHOWN)
  // Check the whole matching entry so clipping cannot expose part of a password or key.
  const hideNotes = Boolean(notes && (await secretIn([person.notes])))
  const history = await Promise.all(
    nearby.map(async ({ at, text }) => ((await secretIn([text])) ? null : { at, text })),
  )
  const entries = history.filter((entry) => entry !== null)

  return {
    note: `${DATA_NOTE} Cite People and the saved date if known. Prefer a newer entry only when it clearly updates the same agreement. Ask if the entries conflict or the current agreement is unclear. An incomplete search is not proof that nothing was agreed.`,
    person: identity(person),
    source: { area: 'people', open },
    ...(notes && !hideNotes ? { notes } : {}),
    history: entries,
    incomplete: Boolean(
      notes?.clipped || hideNotes || history.length < log.length || entries.length < nearby.length,
    ),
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
  const found = people.filter(
    (person) =>
      matches(
        query,
        person.name,
        person.relation,
        person.notes,
        person.contact,
        ...(person.log ?? []).map((line) => line.text),
      ) ||
      (query !== undefined && detailsMatch(query, person)),
  )

  const ambiguous = Boolean(query && found.length > 1)
  const listed = found.slice(0, MAX_LISTED)

  return {
    note: DATA_NOTE,
    people: ambiguous
      ? listed.map((person) => ({ ...identity(person), contact: person.contact }))
      : listed.map(personView),
    more: found.length > MAX_LISTED,
    ...(ambiguous
      ? { ambiguous: 'Confirm which contact the person means before using their history.' }
      : {}),
  }
}
