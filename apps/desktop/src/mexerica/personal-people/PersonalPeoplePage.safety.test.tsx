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
const applied: string[] = []
let mode: 'up' | 'down' | 'refused' = 'up'
const ok = (value: unknown): PeopleReply => ({ ok: true, value })

async function server(_scope: PeopleScope, request: PeopleRequest): Promise<PeopleReply> {
  if (request.kind === 'apply') applied.push(request.operation.kind)
  if (mode === 'down') return { ok: false, status: 0 }
  if (mode === 'refused') return { ok: false, status: 404 }
  if (request.kind === 'capability') return ok({ personalPeople: true, version: 1 })
  if (request.kind === 'snapshot') return ok(structuredClone(store))
  const op = request.operation
  const index = store.people.findIndex(({ id }) => id === op.id)

  store.revision += 1
  if (op.kind === 'person.delete') store.people.splice(index, 1)
  else if (op.kind === 'person.edit')
    store.people[index] = { ...op.fields, id: op.id, rev: store.revision }

  return ok({ revision: store.revision })
}

Object.assign(dom, { api: { apiUrlSync: () => A.server, mexericaPersonalPeople: server } })
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { peopleCall, peopleCapabilityQuery, peopleSnapshotQuery, newOperation } =
  await import('./client')
const { PersonalPeoplePage } = await import('./PersonalPeoplePage')
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

async function settle() {
  for (let round = 0; round < 6; round += 1)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}
async function mount() {
  root?.unmount()
  queryClient.clear()
  root = createRoot(container as unknown as Element)
  await act(() => root?.render(<PersonalPeoplePage scope={A} />))
  await settle()
}
const button = (name: string) =>
  [
    ...container.querySelectorAll('button'),
    ...(globalThis.document as unknown as Document).body.querySelectorAll('button'),
  ].find(
    (el) => el.textContent?.trim() === name || el.getAttribute('aria-label') === name,
  ) as unknown as HTMLButtonElement | undefined
const press = async (name: string) => {
  const found = button(name)

  assert.ok(found, `missing button ${name}`)
  await act(() => found.click())
  await settle()
}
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
const refresh = async () => {
  await act(() => queryClient.invalidateQueries())
  await settle()
}

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  store.revision = 0
  store.people = []
  applied.length = 0
  mode = 'up'
})

for (const lost of ['down', 'refused'] as const)
  test(`a delete already open sends nothing once the area is ${lost}`, async () => {
    seed('Pessoa A')
    await mount()
    await act(() =>
      (container.querySelector('ul li button') as unknown as HTMLButtonElement).click(),
    )
    await settle()
    await press('Edit here')
    await press('Delete person')
    mode = lost
    await refresh()
    const confirm = button('Delete')

    if (confirm) await act(() => confirm.click())
    await settle()
    assert.deepEqual(applied, [])
    assert.equal(store.people.length, 1)
  })

test('a write, such as a toast retry, is refused locally until access is checked again', async () => {
  seed('Pessoa A')
  const person = store.people[0]!
  const retry = newOperation({ kind: 'person.delete', id: person.id, baseRev: person.rev })

  await act(() => queryClient.fetchQuery({ ...peopleCapabilityQuery(A), gcTime: Infinity }))
  await act(() => queryClient.fetchQuery({ ...peopleSnapshotQuery(A), gcTime: Infinity }))
  mode = 'down'
  await act(() => queryClient.refetchQueries({ queryKey: peopleCapabilityQuery(A).queryKey }))
  await assert.rejects(peopleCall(A, { kind: 'apply', operation: retry }))
  mode = 'refused'
  await act(() => queryClient.refetchQueries({ queryKey: peopleCapabilityQuery(A).queryKey }))
  await assert.rejects(peopleCall(A, { kind: 'apply', operation: retry }))
  assert.deepEqual(applied, [])
  mode = 'up'
  await act(() => queryClient.refetchQueries({ queryKey: peopleCapabilityQuery(A).queryKey }))
  await peopleCall(A, { kind: 'apply', operation: retry })
  assert.deepEqual(applied, ['person.delete'])
})

test('a write without a fresh check in this window asks again: refused stays local, up goes through', async () => {
  seed('Pessoa A')
  const person = store.people[0]!
  const remove = newOperation({ kind: 'person.delete', id: person.id, baseRev: person.rev })

  queryClient.clear()
  mode = 'refused'
  await assert.rejects(peopleCall(A, { kind: 'apply', operation: remove }))
  mode = 'down'
  queryClient.clear()
  await assert.rejects(peopleCall(A, { kind: 'apply', operation: remove }))
  assert.deepEqual(applied, [])
  mode = 'up'
  queryClient.clear()
  await peopleCall(A, { kind: 'apply', operation: remove })
  assert.deepEqual(applied, ['person.delete'])
})
