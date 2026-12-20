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
const store: { revision: number; people: Person[] } = { revision: 0, people: [] }
const creates: string[] = []
let mode: 'up' | 'down' | 'refused' = 'up'
let gate: Promise<void> | undefined
const ok = (value: unknown): PeopleReply => ({ ok: true, value })

async function server(_scope: PeopleScope, request: PeopleRequest): Promise<PeopleReply> {
  if (request.kind === 'apply') await gate
  if (mode === 'down') return { ok: false, status: 0 }
  if (mode === 'refused') return { ok: false, status: 404 }
  if (request.kind === 'capability') return ok({ personalPeople: true, version: 1 })
  if (request.kind === 'snapshot') return ok(structuredClone(store))
  const op = request.operation
  const index = store.people.findIndex(({ id }) => id === op.id)
  const revision = store.revision + 1

  if (op.kind === 'person.create') {
    creates.push(op.opId)
    if (index >= 0) return ok({ revision: store.revision })
    store.people.push({ ...op.fields, id: op.id, rev: revision })
  } else if (store.people[index]?.rev !== op.baseRev)
    return { ok: false, status: 409, code: 'personal_people_conflict' }
  else if (op.kind === 'person.edit')
    store.people[index] = { ...op.fields, id: op.id, rev: revision }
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
async function mount(clear = true) {
  root?.unmount()
  if (clear) queryClient.clear()
  root = createRoot(container as unknown as Element)
  await act(() => root?.render(<PersonalPeoplePage scope={A} />))
  await settle()
}
function type(element: Element | null | undefined, value: string) {
  assert.ok(element, 'missing field')
  const input = element as unknown as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

  setter?.call(input, value)
  input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
}
const nameField = () =>
  (globalThis.document as unknown as Document).body.querySelector(
    '[role="dialog"] input, .personal-area-detail form input',
  ) as unknown as HTMLInputElement | null
const button = (name: string) =>
  [
    ...container.querySelectorAll('button'),
    ...(globalThis.document as unknown as Document).body.querySelectorAll('button'),
  ].find(
    (el) => el.textContent?.trim() === name || el.getAttribute('aria-label') === name,
  ) as unknown as HTMLButtonElement | undefined
const saveByKeyboard = () =>
  act(() =>
    nameField()?.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 's',
        ctrlKey: true,
      }) as unknown as Event,
    ),
  )
const seed = (name: string) => {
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
const openFirst = async () => {
  await act(() => (container.querySelector('ul li button') as unknown as HTMLButtonElement).click())
  await settle()
  await act(() => button('Edit here')?.click())
  await settle()
}
const refresh = async () => {
  await act(() => queryClient.invalidateQueries())
  await settle()
}

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  store.revision = 0
  store.people = []
  creates.length = 0
  mode = 'up'
  gate = undefined
})

test('a transient capability failure keeps the draft and blocks saving until it recovers', async () => {
  seed('Pessoa A')
  await mount()
  await openFirst()
  type(nameField(), 'Pessoa A editada')
  mode = 'down'
  await refresh()
  assert.equal(nameField()?.value, 'Pessoa A editada', 'the editor stays with the draft')
  assert.doesNotMatch(container.textContent ?? '', /not available/u)
  assert.equal(button('Save')?.disabled, true, 'no write while it is down')
  mode = 'up'
  await refresh()
  assert.equal(button('Save')?.disabled, false)
  await act(() => button('Save')?.click())
  await settle()
  assert.equal(store.people[0]?.name, 'Pessoa A editada')
})

test('a refusal is told apart from a failure', async () => {
  seed('Pessoa A')
  await mount()
  mode = 'refused'
  await refresh()
  assert.match(container.textContent ?? '', /People is not available/u)
})

test('closing the editor with changes asks first and keeps the changes', async () => {
  seed('Pessoa A')
  await mount()
  await openFirst()
  type(nameField(), 'Pessoa A alterada')
  await settle()
  await act(() =>
    nameField()?.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Escape',
      }) as unknown as Event,
    ),
  )
  await settle()
  const body = (globalThis.document as unknown as Document).body

  assert.match(body.textContent ?? '', /Discard changes\?/u)
  const keep = [...body.querySelectorAll('[role="alertdialog"] button')].find(
    (el) => el.textContent?.trim() === 'Cancel',
  ) as unknown as HTMLButtonElement

  await act(() => keep.click())
  await settle()
  assert.equal(nameField()?.value, 'Pessoa A alterada')
  assert.equal(store.people[0]?.name, 'Pessoa A')
})

test('saving a new person twice before the answer adds one person', async () => {
  await mount()
  const release = Promise.withResolvers<void>()

  gate = release.promise
  await act(() => button('New person')?.click())
  await settle()
  type(nameField(), 'Pessoa C')
  await settle()
  await act(() => button('Save')?.click())
  await saveByKeyboard()
  release.resolve()
  gate = undefined
  await settle()
  assert.equal(store.people.length, 1)
  assert.equal(new Set(creates).size, 1)
  assert.equal(nameField(), null, 'the dialog closes once saved')
})

test('leaving the page with unsaved changes brings them back on return in the same account', async () => {
  seed('Pessoa A')
  await mount()
  await openFirst()
  type(nameField(), 'Pessoa A rascunho')
  await act(() => root?.render(<div />))
  await settle()
  await mount(false)
  await openFirst()
  assert.equal(nameField()?.value, 'Pessoa A rascunho')
  assert.equal(store.people[0]?.name, 'Pessoa A', 'nothing was saved without the person asking')
})
