import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Note, NotesReply, NotesRequest, NotesScope } from './contract'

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

const A: NotesScope = {
  server: 'https://lab.invalid',
  teamId: 'a'.repeat(24),
  userId: '1'.repeat(24),
}
const notes: Note[] = []
const creates: string[] = []
let mode: 'up' | 'down' | 'refused' = 'up'
let gate: Promise<void> | undefined
const ok = (value: unknown): NotesReply => ({ ok: true, value })

async function server(_scope: NotesScope, request: NotesRequest): Promise<NotesReply> {
  if (request.kind === 'apply') await gate
  if (mode === 'down') return { ok: false, status: 0 }
  if (mode === 'refused') return { ok: false, status: 404 }
  if (request.kind === 'capability') return ok({ personalNotes: true, version: 1 })
  if (request.kind === 'list')
    return ok({
      notes: notes.map(({ body, ...note }) => ({ ...note, preview: body.slice(0, 240) })),
    })
  if (request.kind === 'search') return ok({ notes: [] })
  if (request.kind === 'read') {
    const note = notes.find(({ id }) => id === request.id)

    return note
      ? ok(structuredClone(note))
      : { ok: false, status: 409, code: 'personal_notes_gone' }
  }
  const op = request.operation
  const now = new Date().toISOString()

  if (op.kind === 'note.create') {
    creates.push(op.opId)
    if (notes.some(({ id }) => id === op.id)) return ok({ id: op.id, rev: 1 })
    notes.unshift({ ...op.fields, id: op.id, rev: 1, createdAt: now, updatedAt: now })

    return ok({ id: op.id, rev: 1 })
  }
  const index = notes.findIndex(({ id }) => id === op.id)
  const note = notes[index]

  if (!note) return { ok: false, status: 409, code: 'personal_notes_gone' }
  if (note.rev !== op.baseRev) return { ok: false, status: 409, code: 'personal_notes_conflict' }
  if (op.kind === 'note.delete') {
    notes.splice(index, 1)

    return ok({ id: op.id, rev: null })
  }
  notes[index] = { ...note, ...op.fields, rev: note.rev + 1, updatedAt: now }

  return ok({ id: op.id, rev: note.rev + 1 })
}

Object.assign(dom, { api: { apiUrlSync: () => A.server, mexericaPersonalNotes: server } })
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { PersonalNotesPage } = await import('./PersonalNotesPage')
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)))

async function settle() {
  for (let round = 0; round < 6; round += 1) await wait(0)
}
async function mount(clear = true) {
  root?.unmount()
  if (clear) queryClient.clear()
  root = createRoot(container as unknown as Element)
  await act(() => root?.render(<PersonalNotesPage scope={A} />))
  await settle()
}
function type(element: Element | null | undefined, value: string) {
  assert.ok(element, 'missing field')
  const input = element as unknown as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

  setter?.call(input, value)
  input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
}
const enter = (element: Element | null) =>
  act(() =>
    element?.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Enter',
      }) as unknown as Event,
    ),
  )
const field = (label: string) => dom.document.body.querySelector(`[aria-label="${label}"]`)
const body = () => (field('Note text') as unknown as HTMLTextAreaElement | null)?.value
const text = () => dom.document.body.textContent ?? ''
const seed = (title: string, text = '') => {
  const now = new Date().toISOString()

  notes.push({
    id: crypto.randomUUID(),
    rev: 1,
    title,
    body: text,
    category: '',
    createdAt: now,
    updatedAt: now,
  })
}
const press = async (name: string) => {
  const found = [...dom.document.body.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === name || el.getAttribute('aria-label') === name,
  )

  assert.ok(found, `missing button ${name}`)
  await act(() => (found as unknown as HTMLButtonElement).click())
  await settle()
}
const openFirst = async () => {
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
}
const refresh = async () => {
  await act(() => queryClient.invalidateQueries())
  await settle()
}

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  notes.length = 0
  creates.length = 0
  mode = 'up'
  gate = undefined
})

test('the new note dialog: Enter in the title does not save, and Cancel asks before throwing text away', async () => {
  await mount()
  await press('New note')
  type(field('Title'), 'Lista')
  await settle()
  await enter(field('Title'))
  await settle()
  assert.equal(notes.length, 0, 'Enter in the title saves nothing')
  assert.ok(field('Title'), 'the dialog stays open')
  await press('Cancel')
  assert.match(text(), /Discard this note\?/u)
  await press('Discard')
  assert.equal(field('Title'), null)
  assert.equal(notes.length, 0)
  await press('New note')
  await press('Cancel')
  assert.equal(field('Title'), null, 'an empty dialog closes without asking')
})

test('saving twice before the answer creates one note, and a retry reuses the request', async () => {
  await mount()
  const release = Promise.withResolvers<void>()

  gate = release.promise
  await press('New note')
  type(field('Note text'), 'Uma nota só')
  await settle()
  await press('Save')
  await act(() =>
    field('Note text')?.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Enter',
        ctrlKey: true,
      }) as unknown as Event,
    ),
  )
  release.resolve()
  gate = undefined
  await settle()
  assert.equal(notes.length, 1)
  assert.equal(creates.length, 1)

  mode = 'down'
  await press('New note')
  type(field('Note text'), 'Outra nota')
  await settle()
  await press('Save')
  assert.equal((field('Note text') as unknown as HTMLTextAreaElement).value, 'Outra nota')
  mode = 'up'
  await press('Save')
  assert.equal(notes.length, 2)
  assert.equal(new Set(creates.slice(1)).size, 1, 'the retry sends the same request id')
})

test('a transient capability failure keeps the draft, blocks writing, then recovers', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  type(field('Note text'), 'rascunho em andamento')
  mode = 'down'
  await refresh()
  await wait(1_200)
  await settle()
  assert.equal(body(), 'rascunho em andamento', 'the editor stays with the draft')
  assert.doesNotMatch(text(), /not available/u)
  assert.equal(notes[0]?.body, 'original', 'nothing is written while it is down')
  mode = 'up'
  await refresh()
  await wait(1_200)
  await settle()
  assert.equal(notes[0]?.body, 'rascunho em andamento')
})

test('a refusal is told apart from a failure', async () => {
  seed('Nota A')
  await mount()
  mode = 'refused'
  await refresh()
  assert.match(text(), /Notes is not available/u)
})

test('leaving before the automatic save keeps the edit', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  type(field('Note text'), 'editado e saí logo')
  await act(() => root?.render(<div />))
  await wait(50)
  await settle()
  assert.equal(notes[0]?.body, 'editado e saí logo')
})

test('a draft that could not be saved comes back when the note opens again', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  mode = 'down'
  type(field('Note text'), 'texto sem conexão')
  await act(() => root?.render(<div />))
  await settle()
  mode = 'up'
  await mount(false)
  await openFirst()
  assert.equal(body(), 'texto sem conexão')
})
