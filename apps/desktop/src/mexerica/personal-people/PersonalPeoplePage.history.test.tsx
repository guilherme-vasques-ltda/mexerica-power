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
const stores = new Map<string, { revision: number; people: Person[] }>()
const calls: { scope: PeopleScope; request: PeopleRequest }[] = []
let extras = false
let history = true
const ok = (value: unknown): PeopleReply => ({ ok: true, value })

async function server(scope: PeopleScope, request: PeopleRequest): Promise<PeopleReply> {
  calls.push({ scope, request })
  const key = JSON.stringify(scope)
  const store = stores.get(key) ?? { revision: 0, people: [] }

  stores.set(key, store)
  if (request.kind === 'capability')
    return ok({
      personalPeople: true,
      version: 1,
      teamName: 'Equipe A',
      ...(extras ? { personExtras: 1 } : {}),
      ...(history ? { personLog: 1 } : {}),
    })
  if (request.kind === 'snapshot') return ok(structuredClone(store))
  const op = request.operation

  if (!extras && 'fields' in op && 'contact' in op.fields)
    return { ok: false, status: 400, code: 'invalid_request' }
  if (!history && 'fields' in op && 'log' in op.fields)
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

const seed = (): Person => ({
  id: 'p1',
  rev: 1,
  name: 'Ana Souza',
  relation: 'clients',
  notes: 'Prefere contato pela manhã.',
  dates: [],
  routines: [],
  log: [
    { id: 'l1', at: '2026-12-10T12:00:00.000Z', text: 'Pediu orçamento do site.' },
    {
      id: 'l2',
      at: '2026-12-18T12:00:00.000Z',
      text: 'Aprovou o orçamento.',
      sessionId: 'b'.repeat(24),
    },
  ],
})

function store(person = seed()) {
  stores.set(JSON.stringify(A), { revision: 1, people: [person] })
}
async function open() {
  await mount()
  await act(() =>
    (
      container.querySelector('ul[aria-label="People"] li button') as unknown as HTMLElement
    ).click(),
  )
  await settle()
}
const lines = () =>
  [...container.querySelectorAll('section[aria-label="History"] li p:first-child')].map(
    (el) => el.textContent,
  )
const edits = () =>
  calls.flatMap(({ request }) =>
    request.kind === 'apply' && request.operation.kind === 'person.edit' ? [request.operation] : [],
  )
const saved = () => stores.get(JSON.stringify(A))?.people[0]

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  stores.clear()
  calls.length = 0
  extras = false
  history = true
})

test('the list shows the newest history line and the page lists the history newest first', async () => {
  store()
  await open()
  assert.match(
    container.querySelector('ul[aria-label="People"] li')?.textContent ?? '',
    /Aprovou o orçamento\./u,
  )
  assert.deepEqual(lines(), ['Aprovou o orçamento.', 'Pediu orçamento do site.'])
  const link = container.querySelector('section[aria-label="History"] a')

  assert.equal(link?.textContent, 'Open conversation')
  assert.equal(link?.getAttribute('href'), `/teams/${A.teamId}/agent/${'b'.repeat(24)}`)
  assert.equal(
    container.querySelectorAll('section[aria-label="History"] a').length,
    1,
    'only a line from a chat links to it',
  )
})

test('adding and removing a line saves the history and keeps every other field', async () => {
  store()
  await open()
  type(byLabel('Add to the history'), '  Ligar na segunda.  ')
  await settle()
  await act(() => button('Add').click())
  await settle()
  const added = edits().at(-1)

  assert.ok(added && 'fields' in added)
  assert.equal(added.baseRev, 1)
  assert.equal(added.fields.name, 'Ana Souza')
  assert.equal(added.fields.notes, 'Prefere contato pela manhã.')
  assert.equal(added.fields.relation, 'clients')
  assert.deepEqual(
    added.fields.log?.map(({ text }) => text),
    ['Pediu orçamento do site.', 'Aprovou o orçamento.', 'Ligar na segunda.'],
  )
  assert.equal((byLabel('Add to the history') as unknown as HTMLInputElement).value, '')
  assert.equal(lines()[0], 'Ligar na segunda.')

  await act(() =>
    (
      container.querySelectorAll(
        'button[aria-label="Remove this line"]',
      )[2] as unknown as HTMLElement
    ).click(),
  )
  await settle()
  assert.deepEqual(
    saved()?.log?.map(({ text }) => text),
    ['Aprovou o orçamento.', 'Ligar na segunda.'],
  )
  assert.equal(saved()?.notes, 'Prefere contato pela manhã.')
})

test('the history keeps only the newest lines the server keeps', async () => {
  const { MAX_HISTORY, withLine, historyLine } = await import('./history')
  const log = Array.from({ length: MAX_HISTORY }, (_, index) =>
    historyLine(`linha ${String(index)}`),
  )
  const next = withLine(log, historyLine('nova'))

  assert.equal(next.length, MAX_HISTORY)
  assert.equal(next.at(-1)?.text, 'nova')
  assert.equal(next[0]?.text, 'linha 1')
})

test('a server without a history shows the saved lines read-only and never sends one', async () => {
  history = false
  store()
  await open()
  assert.deepEqual(lines(), ['Aprovou o orçamento.', 'Pediu orçamento do site.'])
  assert.equal(byLabel('Add to the history'), null)
  assert.equal(container.querySelector('button[aria-label="Remove this line"]'), null)

  await act(() => button('Edit here').click())
  await settle()
  type(nameField(), 'Ana S.')
  await settle()
  await act(() => button('Save').click())
  await settle()
  const edit = edits().at(-1)

  assert.ok(edit && 'fields' in edit)
  assert.equal('log' in edit.fields, false, 'the editor never sends the history')
  assert.equal(saved()?.name, 'Ana S.')
  assert.equal(saved()?.log?.length, 2, 'the saved history stays')
})

test('a person with no history yet shows the add field only when the server keeps one', async () => {
  store({ ...seed(), log: undefined })
  await open()
  assert.match(container.textContent ?? '', /Nothing in the history yet/u)
  assert.ok(byLabel('Add to the history'))
  await act(() => root?.unmount())
  root = undefined
  history = false
  await open()
  assert.equal(container.querySelector('section[aria-label="History"]'), null)
})

test('the category on the page shows the current one and saves a new choice', async () => {
  store()
  await open()
  const trigger = byLabel('Category') as unknown as HTMLButtonElement

  assert.ok(trigger, 'the category is a control on the page')
  assert.match(trigger.textContent ?? '', /Clients/u)
  await act(() => trigger.click())
  await settle()
  const option = [...dom.document.body.querySelectorAll('[role="option"]')].find(
    (el) => el.textContent?.trim() === 'Family',
  ) as unknown as HTMLElement | undefined

  assert.ok(option, 'the categories are offered')
  await act(() => option.click())
  await settle()
  assert.equal(saved()?.relation, 'family')
  assert.equal(saved()?.log?.length, 2)
})
