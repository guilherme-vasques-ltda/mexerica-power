// Find, add and update contacts in People (MEP-983, MEPO-487): one contact per person, never two.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import {
  MAX_LOG,
  fields as personFields,
  operation as personOperation,
} from '../personal-people/model'

import {
  DATA_NOTE,
  matches,
  MAX_LISTED,
  opId,
  page,
  saved,
  SUGGESTED,
  suggestion,
  valid,
} from './run-shared'
import { detailsMatch, emailsOf, phonesOf, sameDetails, similarNames } from './same-person'

import type { Change, From, Run } from './run-shared'
import type { Fields as PersonFields, Person } from '../personal-people/model'

const HISTORY_SHOWN = 3

export const PEOPLE_RUN = {
  async personal_people_find(owner, data, store) {
    const { people } = await store.people.snapshot(owner)
    const query = data.query as string | undefined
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

    return {
      note: DATA_NOTE,
      people: found.slice(0, MAX_LISTED).map(personView),
      more: found.length > MAX_LISTED,
    }
  },
  async personal_person_create(owner, data, store, from) {
    const { people } = await store.people.snapshot(owner)
    const candidate = data as { name: string; contact?: string; notes?: string }
    const same = sameDetails(candidate, people)
    const similar = data.distinct === true ? [] : similarNames(candidate, people)

    if (same || similar.length)
      return {
        refused:
          'This person may already be in People. Update the existing contact with personal_person_update instead of adding a new one; for a similar name that is someone else, call again with distinct true.',
        existing: (same ? [same] : similar).slice(0, 5).map(personView),
      }
    const id = randomUUID()
    const fields = {
      name: data.name,
      relation: data.relation ?? '',
      notes: data.notes ?? '',
      ...(data.contact ? { contact: data.contact } : {}),
      dates: [],
      routines: [],
      ...(data.addNote ? { log: [logLine(data.addNote as string, from)] } : {}),
    }
    const command = valid(personOperation, { kind: 'person.create', id, opId: opId(), fields })

    if (!from?.autosave) {
      const { opId: _, ...op } = command

      return {
        note: SUGGESTED,
        proposed: suggestion('people', fields.name as string, page(owner, 'people'), op),
      }
    }
    const { rev, acted } = await saved(
      from,
      { kind: 'person', title: candidate.name, target: id },
      async () => (await store.people.apply(owner, command)).revision,
    )

    return {
      created: {
        area: 'people',
        id,
        title: data.name,
        open: page(owner, 'people'),
        undo: { id, rev },
        ...acted,
      },
    }
  },
  async personal_person_update(owner, data, store, from) {
    const { people } = await store.people.snapshot(owner)
    const person = people.find((row) => row.id === data.id)

    if (!person)
      throw new AppError(404, 'not_found', 'No contact with this id. Find it again first.')
    const { id, rev, createdRev: _creation, ...before } = person
    const log = data.addNote
      ? [...(before.log ?? []), logLine(data.addNote as string, from)].slice(-MAX_LOG)
      : before.log
    const asked = {
      ...(data.name !== undefined ? { name: data.name as string } : {}),
      ...(data.relation !== undefined ? { relation: data.relation as string } : {}),
      ...(data.contact !== undefined ? { contact: data.contact as string } : {}),
      ...(data.notes !== undefined ? { notes: data.notes as string } : {}),
    }
    const wanted: PersonFields = { ...before, ...asked, ...(log ? { log } : {}) }
    const title = before.name
    const open = page(owner, 'people')

    if (!from?.autosave)
      return {
        note: SUGGESTED,
        proposed: suggestion('people', title, open, {
          kind: 'person.edit',
          id,
          baseRev: rev,
          fields: valid(personFields, wanted),
        }),
      }
    // Adding is automatic; replacing what is saved waits for the person, and the old value stays,
    // unless the person lets it run with its undo on record.
    const replaces = replaced(before, asked)
    const alone = from.replace === true && replaces.length > 0
    const changes = alone ? [] : replaces
    const kept = Object.fromEntries(changes.map(({ field }) => [field, before[field as Field]]))
    const fields: PersonFields = { ...wanted, ...kept }
    const command = valid(personOperation, {
      kind: 'person.edit',
      id,
      baseRev: rev,
      opId: opId(),
      fields,
    })
    const wrote = JSON.stringify(fields) !== JSON.stringify(before)
    const { rev: revision, acted } = wrote
      ? await saved(
          from,
          {
            kind: 'person',
            title,
            target: id,
            before,
            ...(alone ? { changes: replaces, strict: true } : {}),
          },
          async () => (await store.people.apply(owner, command)).revision,
        )
      : { rev, acted: {} }
    const pending = changes.length
      ? {
          note: SUGGESTED,
          proposed: suggestion(
            'people',
            title,
            open,
            {
              kind: 'person.edit',
              id,
              baseRev: revision,
              fields: valid(personFields, { ...fields, ...asked }),
            },
            changes,
          ),
        }
      : {}

    return {
      ...(wrote
        ? {
            updated: {
              area: 'people',
              id,
              title: fields.name,
              open,
              undo: { id, rev: revision, fields: before },
              ...(alone ? { changes: replaces } : {}),
              ...acted,
            },
          }
        : {}),
      ...pending,
    }
  },
} satisfies Record<string, Run>

type Field = 'name' | 'relation' | 'contact' | 'notes'

/** Whether `next` keeps every e-mail and phone of `saved`, or the whole text when it has none. */
function keepsDetails(saved: string, next: string) {
  const emails = emailsOf(next)
  const phones = phonesOf(next)
  const old = [...emailsOf(saved), ...phonesOf(saved)]

  if (!old.length) return next.toLocaleLowerCase().includes(saved.toLocaleLowerCase())

  return (
    emailsOf(saved).every((email) => emails.includes(email)) &&
    phonesOf(saved).every((phone) => phones.includes(phone))
  )
}

const keeps: Record<Field, (saved: string, next: string) => boolean> = {
  name: (saved, next) => saved.trim().toLocaleLowerCase() === next.trim().toLocaleLowerCase(),
  relation: (saved, next) => saved.trim().toLocaleLowerCase() === next.trim().toLocaleLowerCase(),
  contact: keepsDetails,
  notes: (saved, next) => next.includes(saved.trim()),
}

const PARTS = /[·,;|/]/u

/** Only the e-mails and phones that leave and arrive, so the person sees what changes. */
function difference(saved: string, next: string): [string, string] {
  const parts = (text: string) =>
    text
      .split(PARTS)
      .map((part) => part.trim())
      .filter(Boolean)
  const before = parts(saved)
  const after = parts(next)
  const gone = before.filter((part) => !after.includes(part))
  const arrived = after.filter((part) => !before.includes(part))

  return gone.length ? [gone.join(' · '), arrived.join(' · ') || '—'] : [saved, next]
}

/** The asked fields that would replace something saved; filling an empty field only adds. */
function replaced(before: PersonFields, asked: Partial<Record<Field, string>>): Change[] {
  return (Object.keys(asked) as Field[]).flatMap((field) => {
    const saved = before[field] ?? ''
    const next = asked[field] ?? ''

    if (!saved.trim() || keeps[field](saved, next)) return []
    const [from, to] = field === 'contact' ? difference(saved, next) : [saved, next]

    return [{ field, from: from.slice(0, 200), to: to.slice(0, 200) }]
  })
}

/** What a contact looks like to the model: enough to recognize the person and see what is known. */
function personView({ id, name, relation, contact, notes, log }: Person) {
  return {
    id,
    name,
    ...(relation ? { relation } : {}),
    ...(contact ? { contact } : {}),
    ...(notes ? { notes: notes.slice(0, 280) } : {}),
    ...(log?.length
      ? {
          history: log.slice(-HISTORY_SHOWN).map(({ at, text }) => ({ at: at.slice(0, 10), text })),
        }
      : {}),
  }
}

function logLine(text: string, from?: From) {
  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    text,
    ...(from?.sessionId && /^[A-Za-z0-9_-]{1,128}$/u.test(from.sessionId)
      ? { sessionId: from.sessionId }
      : {}),
  }
}
