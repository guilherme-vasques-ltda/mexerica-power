// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { recorded } from '../act-alone/store'
import { opId, services } from '../personal-areas-tools/run-shared'
import {
  contactMatcher,
  emailsOf,
  nameWords,
  phonesOf,
  similarNames,
} from '../personal-areas-tools/same-person'
import { operation as noteOperation } from '../personal-notes/model'
import { MAX_LOG, operation as personOperation } from '../personal-people/model'

import { canonicalReviewText } from './review-policy'
import { AUTO_TAG } from './capture-guard'

import type { Capture } from './capture-rule'
import type { Actor } from '../act-alone/store'
import type { Owner } from '../personal-areas-tools/gate'
import type { Person } from '../personal-people/model'
import type { ClientSession } from 'mongodb'

type Contact = Extract<Capture, { area: 'people' }>
type Guard = (session: ClientSession) => Promise<void>

/** A match in a free-form note, a phone suffix or a partial name can
 * prevent a duplicate, but never authorizes an append. */
export function resolveContact(item: Contact, people: Person[]) {
  const match = contactMatcher(item.contact)

  if (!match) return
  const candidates = people.filter(match)
  const similar = similarNames(item, people)

  if (item.name && !candidates.length && !similar.length) return { create: true as const }
  const person = candidates[0]

  if (
    !person ||
    candidates.length !== 1 ||
    (item.name && nameWords(person.name).join(' ') !== nameWords(item.name).join(' '))
  )
    return
  const exact = item.contact.includes('@')
    ? emailsOf(person.contact).includes(item.contact)
    : phonesOf(person.contact).includes(phonesOf(item.contact)[0]!)

  if (!exact || (person.log?.length ?? 0) >= MAX_LOG) return
  const fact = item.text.toLowerCase()

  if (
    person.notes.toLowerCase().includes(fact) ||
    person.log?.some((line) => line.text.toLowerCase().endsWith(fact))
  )
    return

  return { create: false as const, person }
}

export async function saveAreaCapture(
  owner: Owner,
  actor: Actor,
  item: Exclude<Capture, { area: 'memory' }>,
  name: string,
  guard: Guard,
) {
  const store = services()
  const at = new Date().toISOString()
  const by = [AUTO_TAG, name, at].join(' · ')

  if (item.area === 'notes') {
    const id = randomUUID()
    const canonical = canonicalReviewText(item.text)
    const notes = await store.notes.list(owner)

    if (
      notes.some(
        (note) =>
          canonicalReviewText(note.title) === canonical ||
          canonicalReviewText(note.preview.split('\n')[0] ?? '') === canonical,
      )
    )
      return
    const command = noteOperation.parse({
      kind: 'note.create',
      id,
      opId: opId(),
      fields: { title: item.title, body: `${item.text}\n\n${by}`, category: AUTO_TAG },
    })

    return recorded(
      actor,
      { kind: 'note', title: item.title, target: id, strict: true, alone: true },
      async () => (await store.notes.apply(owner, command, guard)).rev,
    )
  }

  const { people, revision } = await store.people.snapshot(owner)
  const result = resolveContact(item, people)

  if (!result) return
  const previous = result.create ? undefined : result.person
  const id = previous?.id ?? randomUUID()
  const before = previous && withoutRevision(previous)
  const entry = { id: randomUUID(), at, text: `${by} · ${item.text}`, sessionId: actor.sessionId }
  const fields = before ?? {
    name: item.name,
    contact: item.contact,
    notes: '',
    relation: '',
    dates: [],
    routines: [],
  }
  const command = personOperation.parse({
    ...(previous ? { kind: 'person.edit', baseRev: previous.rev } : { kind: 'person.create' }),
    id,
    opId: opId(),
    fields: { ...fields, log: [...(before?.log ?? []), entry] },
  })

  return recorded(
    actor,
    {
      kind: 'person',
      title: fields.name,
      target: id,
      strict: true,
      alone: true,
      ...(before ? { before } : {}),
    },
    async () => (await store.people.apply(owner, command, { revision, guard })).revision,
  )
}

function withoutRevision({ id: _id, rev: _rev, createdRev: _createdRev, ...fields }: Person) {
  return fields
}
