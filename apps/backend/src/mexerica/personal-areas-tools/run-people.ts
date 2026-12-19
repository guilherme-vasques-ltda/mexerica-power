// Find, add and update contacts in People (MEP-983, MEPO-487): one contact per person, never two.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { MAX_LOG, operation as personOperation } from '../personal-people/model'

import { DATA_NOTE, matches, MAX_LISTED, opId, page, valid } from './run-shared'
import { detailsMatch, sameDetails, similarNames } from './same-person'

import type { From, Run } from './run-shared'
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
    const { revision } = await store.people.apply(
      owner,
      valid(personOperation, { kind: 'person.create', id, opId: opId(), fields }),
    )

    return {
      created: {
        area: 'people',
        id,
        title: data.name,
        open: page(owner, 'people'),
        undo: { id, rev: revision },
      },
    }
  },
  async personal_person_update(owner, data, store, from) {
    const { people } = await store.people.snapshot(owner)
    const person = people.find((row) => row.id === data.id)

    if (!person)
      throw new AppError(404, 'not_found', 'No contact with this id. Find it again first.')
    const { id, rev, ...before } = person
    const log = data.addNote
      ? [...(before.log ?? []), logLine(data.addNote as string, from)].slice(-MAX_LOG)
      : before.log
    const fields: PersonFields = {
      ...before,
      ...(data.name !== undefined ? { name: data.name as string } : {}),
      ...(data.relation !== undefined ? { relation: data.relation as string } : {}),
      ...(data.contact !== undefined ? { contact: data.contact as string } : {}),
      ...(data.notes !== undefined ? { notes: data.notes as string } : {}),
      ...(log ? { log } : {}),
    }
    const { revision } = await store.people.apply(
      owner,
      valid(personOperation, { kind: 'person.edit', id, baseRev: rev, opId: opId(), fields }),
    )

    return {
      updated: {
        area: 'people',
        id,
        title: fields.name,
        open: page(owner, 'people'),
        undo: { id, rev: revision, fields: before },
      },
    }
  },
} satisfies Record<string, Run>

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
