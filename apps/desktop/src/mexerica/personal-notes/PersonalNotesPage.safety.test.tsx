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
const applied: string[] = []
/** The account and team each edit was sent as, and the text it carried. */
const edits: { scope: NotesScope; body: string }[] = []
/** The last request of each note, answered again as the real server does. */
const lastOps = new Map<string, string>()
/** While on, saves land but their answers never arrive. */
let lost = false
let extras = false
let mode: 'up' | 'down' | 'refused' = 'up'
let gate: Promise<void> | undefined
const ok = (value: unknown): NotesReply => ({ ok: true, value })

async function server(scope: NotesScope, request: NotesRequest): Promise<NotesReply> {
  const current = mode

  if (request.kind === 'apply') {
    applied.push(request.operation.kind)
    if (request.operation.kind === 'note.edit')
      edits.push({ scope, body: request.operation.fields.body })
    await gate
  }
  if (current === 'down') return { ok: false, status: 0 }
  if (current === 'refused') return { ok: false, status: 404 }
  if (request.kind === 'capability')
    return ok({ personalNotes: true, version: 1, ...(extras ? { noteExtras: 1 } : {}) })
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
  const index = notes.findIndex(({ id }) => id === op.id)
  const note = notes[index]

  if (op.kind === 'note.create' || !note)
    return { ok: false, status: 409, code: 'personal_notes_gone' }
  if (lastOps.get(op.id) === op.opId) return ok({ id: op.id, rev: note.rev })
  if (note.rev !== op.baseRev) return { ok: false, status: 409, code: 'personal_notes_conflict' }
  if (op.kind === 'note.delete') {
    notes.splice(index, 1)

    return ok({ id: op.id, rev: null })
  }
  notes[index] = { ...note, ...op.fields, rev: note.rev + 1 }
  lastOps.set(op.id, op.opId)
  if (lost) return { ok: false, status: 0 }

  return ok({ id: op.id, rev: note.rev + 1 })
}

Object.assign(dom, { api: { apiUrlSync: () => A.server, mexericaPersonalNotes: server } })
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { PersonalNotesPage } = await import('./PersonalNotesPage')
const { notesCall, newOperation: notesOperation } = await import('./client')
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
const leave = async () => {
  await act(() => root?.render(<div />))
  await settle()
}

function type(element: Element | null | undefined, value: string) {
  assert.ok(element, 'missing field')
  const input = element as unknown as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

  setter?.call(input, value)
  input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
}
const field = (label: string) => dom.document.body.querySelector(`[aria-label="${label}"]`)
const body = () => (field('Note text') as unknown as HTMLTextAreaElement | null)?.value
const button = (name: string) =>
  [
    ...dom.document.body.querySelectorAll('button'),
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
const seed = (title: string, text = '') =>
  notes.push({
    id: crypto.randomUUID(),
    rev: 1,
    title,
    body: text,
    category: '',
    createdAt: '2026-12-17T12:00:00Z',
    updatedAt: '2026-12-17T12:00:00Z',
  })
const openFirst = async () => {
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
}
const status = () =>
  dom.document.body.querySelector('[role="status"][aria-live]')?.textContent ?? ''
const autosave = async () => {
  await wait(1_200)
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
  applied.length = 0
  edits.length = 0
  lastOps.clear()
  lost = false
  extras = false
  mode = 'up'
  gate = undefined
})

test('a revoked area sends nothing as the editor closes, and saving works again once access is back', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  type(field('Note text'), 'rascunho antes da revogação')
  mode = 'refused'
  await refresh()
  await wait(1_200)
  await settle()
  assert.match(container.textContent ?? '', /Notes is not available/u)
  assert.deepEqual(applied, [], 'no write after the refusal')
  mode = 'up'
  await refresh()
  await openFirst()
  type(field('Note text'), 'depois da volta')
  await wait(1_200)
  await settle()
  assert.equal(notes[0]?.body, 'depois da volta')
})

test('a delete confirmed after the connection dropped calls nothing', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  await press('Delete note')
  mode = 'down'
  await refresh()
  await press('Delete')
  assert.deepEqual(applied, [])
  assert.equal(notes.length, 1)
})

test('keeping my version while offline waits, then saves once access is back', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  notes[0] = { ...notes[0]!, body: 'de outro aparelho', rev: 2 }
  type(field('Note text'), 'minha versão')
  await wait(1_200)
  await settle()
  assert.match(dom.document.body.textContent ?? '', /Changed elsewhere/u)
  const before = applied.length

  mode = 'down'
  await refresh()
  await press('Keep mine')
  assert.equal(applied.length, before, 'no write while offline')
  mode = 'up'
  await refresh()
  await settle()
  assert.equal(notes[0]?.body, 'minha versão')
})

test('an old save finishing late never erases a newer draft of the same note', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  const release = Promise.withResolvers<void>()

  gate = release.promise
  type(field('Note text'), 'V1')
  await leave()
  await mount(false)
  await openFirst()
  type(field('Note text'), 'V2')
  mode = 'down'
  gate = undefined
  await wait(1_200)
  await leave()
  release.resolve()
  await settle()
  mode = 'up'
  await mount(false)
  await openFirst()
  assert.equal(body(), 'V2')
})

test('a write without a fresh check in this window asks again: refused stays local, up goes through', async () => {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()

  notes.push({
    id,
    rev: 1,
    title: 'Nota A',
    body: 'texto',
    category: '',
    createdAt: now,
    updatedAt: now,
  })
  const remove = notesOperation({ kind: 'note.delete', id, baseRev: 1 })

  queryClient.clear()
  mode = 'refused'
  await assert.rejects(notesCall(A, { kind: 'apply', operation: remove }))
  mode = 'down'
  queryClient.clear()
  await assert.rejects(notesCall(A, { kind: 'apply', operation: remove }))
  assert.deepEqual(applied, [])
  mode = 'up'
  queryClient.clear()
  await notesCall(A, { kind: 'apply', operation: remove })
  assert.deepEqual(applied, ['note.delete'])
  assert.equal(notes.length, 0)
})

test('a lost answer: typing on saves the newest text, with no "changed elsewhere"', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  lost = true
  type(field('Note text'), 'texto')
  await autosave()
  assert.match(status(), /Not saved/u)
  assert.equal(notes[0]?.body, 'texto', 'it landed')
  lost = false
  type(field('Note text'), 'texto maior')
  await autosave()
  assert.match(status(), /^Saved/u)
  assert.equal(notes[0]?.body, 'texto maior')
})

test('a lost answer, then color and archive: same saver, no "changed elsewhere"', async () => {
  extras = true
  seed('Nota A', 'original')
  Object.assign(notes[0]!, { color: '', pinned: false, archived: false })
  await mount()
  await openFirst()
  lost = true
  await press('Pin note')
  await autosave()
  assert.equal(notes[0]?.pinned, true, 'it landed')
  lost = false
  await press('Yellow')
  await press('Archive note')
  await autosave()
  assert.match(status(), /^Saved/u)
  assert.deepEqual([notes[0]?.color, notes[0]?.pinned, notes[0]?.archived], ['yellow', true, true])
})

test('switching notes after a lost answer saves the first one and opens the other', async () => {
  seed('Nota A', 'original')
  seed('Nota B', 'outra')
  await mount()
  await openFirst()
  lost = true
  type(field('Note text'), 'texto')
  await autosave()
  lost = false
  type(field('Note text'), 'texto maior')
  await act(() =>
    (container.querySelectorAll('li button')[1] as unknown as HTMLButtonElement).click(),
  )
  await settle()
  assert.equal(body(), 'outra')
  assert.deepEqual(
    notes.map((note) => note.body),
    ['texto maior', 'outra'],
  )
})

test('an editor closed while its answer is being lost saves the newest text when it opens again', async () => {
  seed('Nota A', 'original')
  await mount()
  await openFirst()
  const release = Promise.withResolvers<void>()

  gate = release.promise
  lost = true
  type(field('Note text'), 'V1')
  await autosave()
  type(field('Note text'), 'V2')
  await leave()
  release.resolve()
  await settle()
  assert.equal(notes[0]?.body, 'V1', 'it landed')
  lost = false
  await mount(false)
  await openFirst()
  assert.equal(body(), 'V2')
  assert.match(status(), /^Saved/u)
  assert.equal(notes[0]?.body, 'V2')
})

for (const [who, other] of [
  ['account', { ...A, userId: '2'.repeat(24) }],
  ['team', { ...A, teamId: 'b'.repeat(24) }],
] as const)
  test(`another ${who} after a lost answer: what waited is never sent there`, async () => {
    seed('Nota A', 'original')
    await mount()
    await openFirst()
    lost = true
    type(field('Note text'), 'texto')
    await autosave()
    type(field('Note text'), 'texto maior')
    await act(() => root?.render(<PersonalNotesPage scope={other} />))
    await settle()
    lost = false
    // The same note id on purpose: only the account and team tell the drafts apart.
    await openFirst()
    type(field('Note text'), 'do outro')
    await autosave()
    assert.deepEqual(
      edits.filter(({ scope }) => scope !== A).map((edit) => edit.body),
      ['do outro'],
    )
  })

test('the meeting sheet folds the transcript without changing the editable note', async () => {
  const text = 'Summary\nDetails\n\nTranscript\nOne\nTwo'

  seed('Meeting', text)
  Object.assign(notes[0]!, { category: 'meetings' })
  await mount()
  await openFirst()
  assert.ok(container.querySelector('.personal-area-list button[aria-current="true"]'))
  const transcript = container.querySelector('.personal-area-sheet details')

  assert.equal(transcript?.hasAttribute('open'), false)
  assert.match(transcript?.textContent ?? '', /One\nTwo/u)
  await press('Edit')
  assert.equal(body(), text)
  assert.deepEqual(applied, [])
})

test('typing the transcript heading cannot fold a meeting while editing', async () => {
  seed('Meeting', 'Summary')
  Object.assign(notes[0]!, { category: 'meetings' })
  await mount()
  await openFirst()
  const text = 'Summary\n\nTranscript\n'

  await act(() => type(field('Note text'), text))
  assert.equal(body(), text)
})
