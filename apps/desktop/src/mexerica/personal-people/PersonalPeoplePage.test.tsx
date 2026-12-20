import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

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

const A: PeopleScope = {
  server: 'https://lab.invalid',
  teamId: 'a'.repeat(24),
  userId: '1'.repeat(24),
}
const B: PeopleScope = { ...A, userId: '2'.repeat(24) }
const stores = new Map<string, { revision: number; people: Person[] }>()
const calls: { scope: PeopleScope; request: PeopleRequest }[] = []
let gate: ((scope: PeopleScope, request: PeopleRequest) => Promise<void>) | undefined
let refuse = new Set<string>()
let extras = false
const ok = (value: unknown): PeopleReply => ({ ok: true, value })

async function server(scope: PeopleScope, request: PeopleRequest): Promise<PeopleReply> {
  calls.push({ scope, request })
  await gate?.(scope, request)
  if (refuse.has(scope.userId)) return { ok: false, status: 404 }
  const key = JSON.stringify(scope)
  const store = stores.get(key) ?? { revision: 0, people: [] }

  stores.set(key, store)
  if (request.kind === 'capability')
    return ok({
      personalPeople: true,
      version: 1,
      teamName: 'Equipe A',
      ...(extras ? { personExtras: 1 } : {}),
    })
  if (request.kind === 'snapshot') return ok(structuredClone(store))
  const op = request.operation

  if (!extras && 'fields' in op && 'contact' in op.fields)
    return { ok: false, status: 400, code: 'invalid_request' }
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

Object.assign(dom, { api: { apiUrlSync: () => A.server, mexericaPersonalPeople: server } })
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { PersonalPeoplePage } = await import('./PersonalPeoplePage')
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

async function settle() {
  for (let round = 0; round < 6; round += 1)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}
async function mount(scope = A) {
  root?.unmount()
  queryClient.clear()
  root = createRoot(container as unknown as Element)
  await act(() => root?.render(<PersonalPeoplePage scope={scope} />))
  await settle()
}
function type(element: Element | null | undefined, value: string) {
  assert.ok(element, 'missing field')
  const input = element as unknown as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

  setter?.call(input, value)
  input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
}
const byLabel = (label: string) => dom.document.body.querySelector(`[aria-label="${label}"]`)
const button = (text: string) => {
  const found = [...dom.document.body.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === text || el.getAttribute('aria-label') === text,
  )

  assert.ok(found, `missing button ${text}`)

  return found as unknown as HTMLButtonElement
}
const nameField = () =>
  dom.document.body.querySelector(
    '[role="dialog"] input, .personal-area-detail form input',
  ) as unknown as HTMLInputElement

async function addPerson(name: string) {
  await act(() => button('New person').click())
  await settle()
  type(nameField(), name)
  await settle()
  await act(() => button('Save').click())
  await settle()
}
async function editRow(index: number) {
  await act(() =>
    (
      [...container.querySelectorAll('ul[aria-label="People"] li button')].at(
        index,
      ) as unknown as HTMLButtonElement
    ).click(),
  )
  await settle()
  await act(() => button('Edit here').click())
  await settle()
}
const rowNames = () =>
  [...container.querySelectorAll('ul[aria-label="People"] li button span:first-child')].map(
    (el) => el.textContent,
  )

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  stores.clear()
  calls.length = 0
  gate = undefined
  refuse = new Set()
  extras = false
})

test('adds in a dialog, edits dates and routines on the page, keeps them after reopening, filters and deletes', async () => {
  await mount()
  assert.match(container.textContent ?? '', /No people yet/u)
  await addPerson('Pessoa A')
  assert.equal(nameField(), null, 'the dialog closes after saving')
  await addPerson('Pessoa A')
  assert.deepEqual(rowNames(), ['Pessoa A', 'Pessoa A'], 'same names stay apart by id')
  await act(() => button('Edit here').click())
  await settle()

  await act(() => button('Add date').click())
  type(
    dom.document.body.querySelectorAll('form[aria-label^="Details"] input[inputmode="numeric"]')[0],
    '32',
  )
  await settle()
  assert.match(dom.document.body.textContent ?? '', /This date does not exist/u)
  assert.equal(button('Save').disabled, true)
  type(
    dom.document.body.querySelectorAll('form[aria-label^="Details"] input[inputmode="numeric"]')[0],
    '31',
  )
  await act(() => button('Add routine').click())
  await settle()
  assert.equal(button('Save').disabled, false)
  await act(() => button('Save').click())
  await settle()
  assert.equal(nameField(), null, 'the editor closes after saving')

  await mount()
  await act(() =>
    (
      container.querySelector('ul[aria-label="People"] li button') as unknown as HTMLButtonElement
    ).click(),
  )
  await settle()
  assert.match(container.textContent ?? '', /Next:/u, 'the next date shows after reopening')
  const stored = [...stores.values()][0]?.people.find((row) => row.dates.length)

  assert.equal(stored?.dates[0]?.day, 31)
  assert.equal(stored?.routines.length, 1)

  type(byLabel('Filter people'), 'zzz')
  await settle()
  assert.deepEqual(rowNames(), [])
  type(byLabel('Filter people'), 'pessoa a')
  await settle()
  assert.equal(rowNames().length, 2)

  await editRow(0)
  await act(() => button('Delete person').click())
  await settle()
  const confirm = [...dom.document.body.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === 'Delete',
  )

  assert.ok(confirm, 'a confirmation is asked')
  await act(() => (confirm as unknown as HTMLButtonElement).click())
  await settle()
  await mount()
  assert.equal(rowNames().length, 1)
})

test('arrow keys move between people and Escape closes the editor', async () => {
  for (const name of ['Pessoa B', 'Pessoa A', 'Pessoa C']) {
    stores.set(JSON.stringify(A), stores.get(JSON.stringify(A)) ?? { revision: 0, people: [] })
    const store = stores.get(JSON.stringify(A))!

    store.revision += 1
    store.people.push({
      id: crypto.randomUUID(),
      rev: store.revision,
      name,
      relation: '',
      notes: '',
      dates: [],
      routines: [],
    })
  }
  await mount()
  assert.deepEqual(rowNames(), ['Pessoa A', 'Pessoa B', 'Pessoa C'])
  const rows = [
    ...container.querySelectorAll('ul[aria-label="People"] li button'),
  ] as unknown as HTMLButtonElement[]

  rows[0]?.focus()
  await act(() =>
    rows[0]?.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }) as unknown as Event,
    ),
  )
  assert.equal(dom.document.activeElement, rows[1])
  await act(() => rows[1]?.click())
  await settle()
  assert.match(container.textContent ?? '', /Pessoa B/u)
  await act(() => button('Edit here').click())
  await settle()
  const name = nameField()

  assert.equal(dom.document.activeElement, name, 'the editor takes focus')
  await act(() =>
    name.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }) as unknown as Event,
    ),
  )
  await settle()
  assert.equal(nameField(), null, 'Escape closes the editor')
})

test('a late answer for the previous owner never shows on the next one, and refusal hides the area', async () => {
  stores.set(JSON.stringify(A), {
    revision: 1,
    people: [
      {
        id: crypto.randomUUID(),
        rev: 1,
        name: 'Pessoa de A',
        relation: '',
        notes: '',
        dates: [],
        routines: [],
      },
    ],
  })
  const release = Promise.withResolvers<void>()

  gate = async (scope, request) => {
    if (scope.userId === A.userId && request.kind === 'snapshot') await release.promise
  }
  await mount(A)
  await act(() => root?.render(<PersonalPeoplePage scope={B} />))
  await settle()
  release.resolve()
  await settle()
  assert.doesNotMatch(container.textContent ?? '', /Pessoa de A/u)
  assert.match(container.textContent ?? '', /No people yet/u)

  refuse = new Set([B.userId])
  const before = calls.length

  await mount(B)
  assert.match(container.textContent ?? '', /People is not available/u)
  assert.deepEqual(
    calls.slice(before).map(({ request }) => request.kind),
    ['capability'],
    'no list is read without the capability',
  )
})

test('categories filter the list and the picker saves a default as its key or a new one by name', async () => {
  const store = { revision: 0, people: [] as Person[] }

  stores.set(JSON.stringify(A), store)
  for (const [name, relation] of [
    ['Pessoa A', 'family'],
    ['Pessoa B', 'Vizinhos'],
    ['Pessoa C', ''],
  ] as const) {
    store.revision += 1
    store.people.push({
      id: crypto.randomUUID(),
      rev: store.revision,
      name,
      relation,
      notes: '',
      dates: [],
      routines: [],
    })
  }
  await mount()
  const filters = container.querySelector('[role="group"][aria-label="Categories"]')

  assert.ok(filters)
  const chip = (label: string) =>
    [...filters.querySelectorAll('button')].find(
      (el) => el.querySelector('span')?.textContent === label,
    ) as unknown as HTMLButtonElement
  const names = [...filters.querySelectorAll('button span:first-child')].map((el) => el.textContent)

  assert.deepEqual(names, [
    'All',
    'Family',
    'Friend',
    'Colleague',
    'Work',
    'Clients',
    'Stakeholders',
    'Service providers',
    'Vizinhos',
  ])
  await act(() => chip('Vizinhos').click())
  assert.deepEqual(rowNames(), ['Pessoa B'])
  await act(() => chip('Family').click())
  assert.deepEqual(rowNames(), ['Pessoa A'])
  await act(() => chip('All').click())
  assert.deepEqual(rowNames(), ['Pessoa A', 'Pessoa B', 'Pessoa C'])

  await editRow(-1)
  const picker = () =>
    dom.document.body.querySelector('form[aria-label^="Details"] [role="radiogroup"]')!
  const option = (label: string) =>
    [...picker().querySelectorAll('button')].find(
      (el) => el.textContent?.trim() === label,
    ) as unknown as HTMLButtonElement

  await act(() => option('Colleague').click())
  await act(() => button('Save').click())
  await settle()
  const saved = calls.findLast(({ request }) => request.kind === 'apply')?.request

  assert.equal(
    saved?.kind === 'apply' &&
      saved.operation.kind === 'person.edit' &&
      saved.operation.fields.relation,
    'colleague',
  )
  await editRow(-1)
  await act(() => option('New category').click())
  type(byLabel('New category name'), 'Academia')
  await act(() =>
    byLabel('New category name')?.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event,
    ),
  )
  await act(() => button('Save').click())
  await settle()
  const custom = calls.findLast(({ request }) => request.kind === 'apply')?.request

  assert.equal(
    custom?.kind === 'apply' &&
      custom.operation.kind === 'person.edit' &&
      custom.operation.fields.relation,
    'Academia',
  )
})

test('a contact field shows and saves only when the server keeps it', async () => {
  await mount()
  await act(() => button('New person').click())
  await settle()
  assert.equal(byLabel('Contact'), null)
  assert.doesNotMatch(dom.document.body.textContent ?? '', /Contact/u)
  type(nameField(), 'Pessoa sem contato')
  await settle()
  await act(() => button('Save').click())
  await settle()
  assert.equal([...stores.values()][0]?.people[0]?.contact, undefined)

  extras = true
  await mount()
  await act(() => button('New person').click())
  await settle()
  type(nameField(), 'Pessoa com contato')
  const contact = [
    ...dom.document.body.querySelectorAll(
      '[role="dialog"] label, .personal-area-detail form label',
    ),
  ].find((el) => el.textContent?.startsWith('Contact'))

  type(contact?.querySelector('input'), 'pessoa@example.test')
  await settle()
  await act(() => button('Save').click())
  await settle()
  const saved = [...stores.values()][0]?.people.find((row) => row.name === 'Pessoa com contato')

  assert.equal(saved?.contact, 'pessoa@example.test')
  assert.match(container.textContent ?? '', /pessoa@example\.test/u, 'the detail shows it')
})
