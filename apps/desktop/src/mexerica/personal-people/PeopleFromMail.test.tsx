import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { MailOp } from '../../../shared/mexerica/mail-contract'
import type { PeopleReply, PeopleRequest, PeopleScope, Person } from './contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

const scope: PeopleScope = {
  server: 'https://lab.invalid',
  teamId: 'a'.repeat(24),
  userId: '1'.repeat(24),
}
const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
const at = (address: string, name = '') => ({ address, name })
const message = (days: number, to: ReturnType<typeof at>[], from = [at('eu@casa.invalid')]) => ({
  date: ago(days),
  from,
  to,
})
const person = (id: string, name: string, contact = ''): Person => ({
  id,
  rev: 1,
  name,
  relation: '',
  notes: '',
  contact,
  dates: [],
  routines: [],
})
let store: { revision: number; people: Person[] }
let features: string[] | undefined
let mailOn = true
let accounts = [{ id: 'acc', address: 'eu@casa.invalid' }]
let sent: ReturnType<typeof message>[][] = []
let inbox: ReturnType<typeof message>[] = []
let refuseAfter = Infinity
let applied = 0
const reads: Extract<MailOp, { kind: 'messages' }>[] = []
const ok = (value: unknown): PeopleReply => ({ ok: true, value })

async function server(_: PeopleScope, request: PeopleRequest): Promise<PeopleReply> {
  if (request.kind === 'capability')
    return ok({ personalPeople: true, version: 1, personExtras: 1, personLog: 1 })
  if (request.kind === 'snapshot') return ok(structuredClone(store))
  if (applied >= refuseAfter) return { ok: false, status: 0 }
  applied += 1
  // What crosses to the server: a field with no value does not arrive.
  const op = JSON.parse(JSON.stringify(request.operation)) as typeof request.operation
  const index = store.people.findIndex(({ id }) => id === op.id)
  const revision = store.revision + 1

  if (op.kind === 'person.create') store.people.push({ ...op.fields, id: op.id, rev: revision })
  else if (store.people[index]?.rev !== op.baseRev)
    return { ok: false, status: 409, code: 'personal_people_conflict' }
  else if (op.kind === 'person.edit')
    store.people[index] = { ...store.people[index], ...op.fields, id: op.id, rev: revision }
  else store.people.splice(index, 1)
  store.revision = revision

  return ok({ revision })
}

async function mail(_user: string, _team: string, op: MailOp): Promise<unknown> {
  if (op.kind === 'state')
    return {
      mail: { version: 1, providers: ['imap'], ...(features ? { features } : {}) },
      active: mailOn,
    }
  if (op.kind === 'accounts') return { accounts }
  if (op.kind === 'folders')
    return {
      folders: [
        { path: 'INBOX', role: 'inbox' },
        { path: 'Enviados', role: 'sent' },
      ],
    }
  assert.ok(op.kind === 'messages', `the search only lists messages, not ${op.kind}`)
  reads.push(op)
  if (op.folder === 'INBOX') return { messages: inbox, nextCursor: null }
  const page = Number(op.cursor ?? 0)

  return {
    messages: sent[page] ?? [],
    nextCursor: page + 1 < sent.length ? String(page + 1) : null,
  }
}

Object.assign(dom, {
  api: { apiUrlSync: () => scope.server, mexericaPersonalPeople: server, mexericaMail: mail },
})
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { PersonalPeoplePage } = await import('./PersonalPeoplePage')
const container = dom.document.createElement('div')

dom.document.body.append(container)
const page = dom.document.body
let root: ReturnType<typeof createRoot> | undefined

async function settle() {
  for (let round = 0; round < 10; round += 1)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}
const button = (label: string) =>
  [...page.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === label || el.getAttribute('aria-label') === label,
  )

async function press(label: string) {
  const found = button(label)

  assert.ok(found, `missing button ${label}`)
  await act(() => found.click())
  await settle()
}
async function mount() {
  root = createRoot(container as unknown as Element)
  await act(() => root?.render(<PersonalPeoplePage scope={scope} />))
  await settle()
}
async function find() {
  await mount()
  await press('Find people in email')
  await press('Find people')
}
const box = (address: string) => page.querySelector(`[role="checkbox"][aria-label="${address}"]`)
const text = () => page.textContent ?? ''

beforeEach(async () => {
  await act(() => root?.unmount())
  queryClient.clear()
  store = { revision: 1, people: [] }
  features = ['forward', 'search']
  mailOn = true
  accounts = [{ id: 'acc', address: 'eu@casa.invalid' }]
  sent = [
    [
      message(1, [at('ana@loja.invalid', 'Ana Souza'), at('eu@casa.invalid')]),
      message(2, [at('ana@loja.invalid'), at('no-reply@loja.invalid')]),
    ],
    [message(3, [at('bruno@loja.invalid')])],
  ]
  inbox = [message(2, [], [at('bruno@loja.invalid', 'Bruno Lima')])]
  refuseAfter = Infinity
  applied = 0
  reads.length = 0
})

test('shows who the person wrote to, saves only who is checked, and takes it all back', async () => {
  await find()
  assert.equal(store.people.length, 0)
  assert.equal(box('ana@loja.invalid')?.getAttribute('aria-checked'), 'true')
  assert.equal(box('bruno@loja.invalid')?.getAttribute('aria-checked'), 'false')
  assert.equal(box('no-reply@loja.invalid'), null)
  assert.equal(
    (page.querySelector('[aria-label="Name of bruno@loja.invalid"]') as unknown as HTMLInputElement)
      .value,
    'Bruno Lima',
  )
  await press('Save selected (1)')
  assert.deepEqual(
    store.people.map(({ name, contact }) => [name, contact]),
    [['Ana Souza', 'ana@loja.invalid']],
  )
  assert.match(text(), /People saved: 1/)
  await press('Undo')
  assert.equal(store.people.length, 0)
})

test('undo leaves alone someone changed after the import', async () => {
  await find()
  await press('Save selected (1)')
  store.people[0] = { ...store.people[0], rev: 99, notes: 'Mudou no celular' }
  await press('Undo')
  assert.equal(store.people.length, 1)
  assert.match(text(), /People saved: 1/)
})

test('undo takes the address back from a contact saved before that field existed', async () => {
  const { contact: _none, ...older } = person('a', 'Ana Souza')

  store.people = [{ ...older, notes: 'Escreve de ana@loja.invalid' }]
  await find()
  await press('Save selected (1)')
  assert.equal(store.people.length, 1)
  assert.equal(store.people[0]?.contact, 'ana@loja.invalid')
  await press('Undo')
  assert.equal(store.people[0]?.contact, '')
  assert.equal(store.people[0]?.notes, 'Escreve de ana@loja.invalid')
})

test('someone already there is not offered again; a same name waits for the person', async () => {
  store.people = [person('a', 'Ana', 'ana@loja.invalid'), person('b', 'Bruno Lima')]
  await find()
  assert.equal(box('ana@loja.invalid'), null)
  assert.match(text(), /Already in People: 1/)
  assert.match(text(), /This may be Bruno Lima/)
  assert.equal(box('bruno@loja.invalid')?.getAttribute('aria-checked'), 'false')
  assert.ok(
    button('Where to save bruno@loja.invalid') ??
      page.querySelector('[aria-label="Where to save bruno@loja.invalid"]'),
  )
})

test('a lost connection keeps the rest of the list, and trying again saves nobody twice', async () => {
  sent[1] = [message(3, [at('bruno@loja.invalid')]), message(4, [at('bruno@loja.invalid')])]
  await find()
  refuseAfter = 1
  await press('Save selected (2)')
  assert.equal(store.people.length, 1)
  refuseAfter = Infinity
  await press('Save selected (1)')
  assert.equal(store.people.length, 2)
  assert.match(text(), /People saved: 2/)
})

test('asks the server for the period, and an older one is stopped by the dates', async () => {
  await find()
  assert.equal(reads[0]?.q, 'newer_than:30d')
  await act(() => root?.unmount())
  queryClient.clear()
  reads.length = 0
  features = undefined
  sent = [
    [message(1, [at('ana@loja.invalid')])],
    [message(45, [at('velho@loja.invalid')])],
    [message(60, [at('antigo@loja.invalid')])],
  ]
  await find()
  assert.equal(reads[0]?.q, undefined)
  assert.equal(reads.filter(({ folder }) => folder === 'Enviados').length, 2)
  assert.equal(box('velho@loja.invalid'), null)
})

test('a long list draws only the rows in view, and saves everyone checked', async () => {
  const everyone = Array.from({ length: 120 }, (_, index) => at(`contato${index}@loja.invalid`))

  sent = [[message(1, everyone), message(2, everyone)]]
  await find()
  assert.ok(page.querySelectorAll('ul[aria-label="People"] > li').length < everyone.length)
  await press('Save selected (120)')
  for (let round = 0; round < 50 && store.people.length < everyone.length; round += 1)
    await settle()
  assert.equal(new Set(store.people.map(({ contact }) => contact)).size, everyone.length)
})

test('without an account it says what to do, and without E-mail there is no way in', async () => {
  accounts = []
  await mount()
  await press('Find people in email')
  assert.match(text(), /Connect an account in Email first/)
  assert.equal(button('Find people')?.disabled, true)
})
