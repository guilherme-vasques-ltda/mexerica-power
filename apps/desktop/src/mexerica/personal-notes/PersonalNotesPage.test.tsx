// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Note, NotesReply, NotesRequest, NotesScope } from './contract'
import type { OpenSummaryDraft } from './savedPageSummaryContext'
import type { UserInfo } from '../../types'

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
const B: NotesScope = { ...A, userId: '2'.repeat(24) }
const stores = new Map<string, Note[]>()
const openedLinks: string[] = []
let gate: ((scope: NotesScope, request: NotesRequest) => Promise<void>) | undefined
let offline = false
let extras = false
let bergaEnabled = false
let bergaReply = async () => ({ sessionId: 'private-berga' })
const bergaRequests: { teamId: string; kind: string }[] = []
const ok = (value: unknown): NotesReply => ({ ok: true, value })
const summary = ({ body, ...note }: Note) => ({ ...note, preview: body.slice(0, 240) })

async function server(scope: NotesScope, request: NotesRequest): Promise<NotesReply> {
  await gate?.(scope, request)
  if (offline && request.kind === 'apply') return { ok: false, status: 0 }
  const key = JSON.stringify(scope)
  const notes = stores.get(key) ?? []

  stores.set(key, notes)
  if (request.kind === 'capability')
    return ok({
      personalNotes: true,
      version: 1,
      teamName: 'Equipe A',
      ...(extras ? { noteExtras: 1 } : {}),
    })
  if (request.kind === 'list') return ok({ notes: notes.map(summary) })
  if (request.kind === 'search') {
    const query = request.query.toLowerCase()

    return ok({
      notes: notes
        .filter((note) => `${note.title}\n${note.body}`.toLowerCase().includes(query))
        .map(summary),
    })
  }
  if (request.kind === 'read') {
    const note = notes.find(({ id }) => id === request.id)

    return note
      ? ok(structuredClone(note))
      : { ok: false, status: 409, code: 'personal_notes_gone' }
  }
  const op = request.operation

  if (
    !extras &&
    'fields' in op &&
    Object.keys(op.fields).some((key) => !['title', 'body', 'category'].includes(key))
  )
    return { ok: false, status: 400, code: 'invalid_request' }
  const index = notes.findIndex(({ id }) => id === op.id)
  const now = new Date().toISOString()

  if (op.kind === 'note.create') {
    notes.unshift({ ...op.fields, id: op.id, rev: 1, createdAt: now, updatedAt: now })

    return ok({ id: op.id, rev: 1 })
  }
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

Object.assign(dom, {
  api: {
    apiUrlSync: () => A.server,
    mexericaPersonalNotes: server,
    appOpenExternal: async (href: string) => openedLinks.push(href),
    mexericaBerga: async (teamId: string, operation: { kind: string }) => {
      bergaRequests.push({ teamId, kind: operation.kind })

      return ok(
        operation.kind === 'capabilities' ? { berga: Number(bergaEnabled) } : await bergaReply(),
      )
    },
  },
})
const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { PersonalNotesPage } = await import('./PersonalNotesPage')
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot> | undefined

const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)))

async function settle() {
  for (let round = 0; round < 6; round += 1) await wait(0)
}
async function mount(scope = A, openSummaryDraft?: OpenSummaryDraft) {
  root?.unmount()
  queryClient.clear()
  root = createRoot(container as unknown as Element)
  await act(() =>
    root?.render(
      <CurrentUserContext value={{ id: scope.userId } as UserInfo}>
        <PersonalNotesPage scope={scope} openSummaryDraft={openSummaryDraft} />
      </CurrentUserContext>,
    ),
  )
  await settle()
}
function type(element: Element | null | undefined, value: string) {
  assert.ok(element, 'missing field')
  const input = element as unknown as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

  setter?.call(input, value)
  input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
}
const key = (element: Element | null, init: Record<string, unknown>) =>
  act(() =>
    element?.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...init,
      }) as unknown as Event,
    ),
  )
const field = (label: string) => dom.document.body.querySelector(`[aria-label="${label}"]`)
const titles = () =>
  [...container.querySelectorAll('li button span:first-child')].map((el) => el.textContent)
const status = () =>
  dom.document.body.querySelector('[role="status"][aria-live]')?.textContent ?? ''
const press = (text: string) => {
  const found = [...dom.document.body.querySelectorAll('button')].find(
    (el) => el.textContent?.trim() === text || el.getAttribute('aria-label') === text,
  )

  assert.ok(found, `missing button ${text}`)

  return act(() => (found as unknown as HTMLButtonElement).click())
}

afterEach(async () => {
  await act(() => root?.unmount())
  root = undefined
  stores.clear()
  openedLinks.length = 0
  gate = undefined
  offline = false
  extras = false
  bergaEnabled = false
  bergaRequests.length = 0
  bergaReply = async () => ({ sessionId: 'private-berga' })
})

test('new note in a dialog, edit with save state, find after reopening, markup as text, confirmed delete', async () => {
  await mount()
  assert.match(container.textContent ?? '', /No notes yet/u)
  await press('New note')
  await settle()
  type(field('Title'), 'Mercado')
  type(field('Note text'), 'leite <img src=x onerror="alert(1)">')
  await settle()
  await press('Save')
  await settle()
  assert.equal(field('Note text'), null, 'the dialog closes after saving')
  assert.deepEqual(titles(), ['Mercado'])
  assert.equal(dom.document.body.querySelectorAll('img').length, 0, 'markup is never rendered')
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
  assert.equal(
    (field('Note text') as unknown as HTMLTextAreaElement).value,
    'leite <img src=x onerror="alert(1)">',
  )

  type(field('Note text'), 'leite e pão')
  await settle()
  assert.match(status(), /Unsaved changes/u)
  await key(field('Note text'), { key: 's', ctrlKey: true })
  await settle()
  assert.match(status(), /Saved/u)

  await mount()
  type(field('Search notes'), 'PÃO')
  await wait(300)
  await settle()
  assert.deepEqual(titles(), ['Mercado'])
  type(field('Search notes'), 'feijão')
  await wait(300)
  await settle()
  assert.deepEqual(titles(), [])
  assert.match(container.textContent ?? '', /No note has this text/u)
  type(field('Search notes'), '')
  await wait(300)
  await settle()
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
  await press('Delete note')
  await settle()
  await press('Delete')
  await settle()
  await mount()
  assert.deepEqual(titles(), [])
})

test('a saved page opens only an eligible address and keeps the written note', async () => {
  const now = new Date().toISOString()
  const url = 'https://www.example.org/guide'
  const body = `${url}\nMinha referência`

  stores.set(JSON.stringify(A), [
    {
      id: crypto.randomUUID(),
      title: 'Guia',
      category: 'Links',
      body,
      rev: 1,
      createdAt: now,
      updatedAt: now,
    },
  ])
  await mount()
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
  await press('Open in browser')
  assert.deepEqual(openedLinks, [url])
  assert.equal((field('Note text') as unknown as HTMLTextAreaElement).value, body)
  type(field('Note text'), 'file:///private/guide.txt')
  await settle()
  assert.ok(
    ![...container.querySelectorAll('button')].some(
      (el) => el.textContent?.trim() === 'Open in browser',
    ),
  )
})

function savedLinkFor(scope: NotesScope, url: string) {
  const now = new Date().toISOString()

  stores.set(JSON.stringify(scope), [
    {
      id: crypto.randomUUID(),
      title: 'Referência',
      category: 'Links',
      body: `${url}\nNota pessoal`,
      rev: 1,
      createdAt: now,
      updatedAt: now,
    },
  ])
}

async function openSavedLink() {
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
}

test('a saved public link can draft a summary with Berga in the original team', async () => {
  bergaEnabled = true
  const url = 'https://www.example.org/guide'
  const opened: Parameters<OpenSummaryDraft>[] = []

  savedLinkFor(A, url)
  await mount(A, (...args) => opened.push(args))
  await openSavedLink()
  assert.equal(
    bergaRequests.some(({ kind }) => kind === 'chat'),
    false,
  )
  await press('Draft summary request')
  await settle()
  assert.deepEqual(opened, [
    [
      'private-berga',
      A.teamId,
      `Summarize this public page in three points: ${url}. Use only content available without signing in, and tell me if the page is unavailable.`,
    ],
  ])
  assert.deepEqual(
    bergaRequests.filter(({ kind }) => kind === 'chat'),
    [{ teamId: A.teamId, kind: 'chat' }],
  )
  assert.equal(stores.get(JSON.stringify(A))?.[0]?.body, `${url}\nNota pessoal`)
  assert.equal(stores.get(JSON.stringify(A))?.[0]?.rev, 1)
})

test('private and local links can be opened without a Berga summary action', async () => {
  bergaEnabled = true
  savedLinkFor(A, 'https://research.internal/saved')
  await mount(A, () => assert.fail('Internal link requested a summary'))
  await openSavedLink()
  assert.ok(
    ![...container.querySelectorAll('button')].some(
      (el) => el.textContent?.trim() === 'Draft summary request',
    ),
  )
  await press('Open in browser')
  assert.deepEqual(openedLinks, ['https://research.internal/saved'])
})

test.each([B, { ...A, teamId: 'b'.repeat(24) }])(
  'a pending summary cannot open after moving to another account or team %#',
  async (nextScope) => {
    bergaEnabled = true
    const pending = Promise.withResolvers<{ sessionId: string }>()
    const opened: Parameters<OpenSummaryDraft>[] = []

    bergaReply = () => pending.promise
    savedLinkFor(A, 'https://www.example.org/guide')
    await mount(A, (...args) => opened.push(args))
    await openSavedLink()
    await press('Draft summary request')
    assert.equal(bergaRequests.filter(({ kind }) => kind === 'chat').length, 1)
    await mount(nextScope, (...args) => opened.push(args))
    await act(() => pending.resolve({ sessionId: 'old-scope-berga' }))
    assert.deepEqual(opened, [])
  },
)

test('a failed save keeps the text, and a conflict offers both versions', async () => {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()

  stores.set(JSON.stringify(A), [
    { id, rev: 1, title: 'Nota A', body: 'original', category: '', createdAt: now, updatedAt: now },
  ])
  await mount()
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
  offline = true
  type(field('Note text'), 'meu texto')
  await key(field('Note text'), { key: 's', metaKey: true })
  await settle()
  assert.match(status(), /Not saved/u)
  assert.equal((field('Note text') as unknown as HTMLTextAreaElement).value, 'meu texto')

  offline = false
  const stored = stores.get(JSON.stringify(A))![0]!

  stores.get(JSON.stringify(A))![0] = { ...stored, body: 'texto de outro aparelho', rev: 2 }
  await press('Try again')
  await settle()
  assert.match(status(), /Changed elsewhere/u)
  const compare =
    dom.document.body.querySelector('[aria-label="Compare versions"]')?.textContent ?? ''

  assert.match(compare, /meu texto/u)
  assert.match(compare, /texto de outro aparelho/u)
  await press('Keep mine')
  await settle()
  assert.match(status(), /Saved/u)
  assert.equal(stores.get(JSON.stringify(A))![0]?.body, 'meu texto')
  assert.equal(stores.get(JSON.stringify(A))![0]?.rev, 3)
})

test('an open note follows a newer version, but never while something typed is unsaved', async () => {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const notes = [
    { id, rev: 1, title: 'Nota A', body: 'original', category: '', createdAt: now, updatedAt: now },
  ]
  const text = () => field('Note text') as unknown as HTMLTextAreaElement
  const grow = async (body: string) => {
    notes[0] = { ...notes[0]!, body, rev: notes[0]!.rev + 1 }
    await act(() => queryClient.invalidateQueries({ queryKey: ['mexerica-personal-notes'] }))
    await settle()
  }

  stores.set(JSON.stringify(A), notes)
  await mount()
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
  await grow('com transcrição')
  assert.equal(text().value, 'com transcrição')
  type(text(), 'com transcrição e mais')
  await key(text(), { key: 's', metaKey: true })
  await settle()
  assert.match(status(), /Saved/u)
  assert.equal(notes[0]?.body, 'com transcrição e mais')

  type(text(), 'com MINHA transcrição e mais')
  text().setSelectionRange(9, 9)
  await grow('de outro aparelho')
  assert.equal(text().value, 'com MINHA transcrição e mais')
  assert.equal(text().selectionStart, 9)
  await key(text(), { key: 's', metaKey: true })
  await settle()
  assert.match(status(), /Changed elsewhere/u)
  assert.equal(notes[0]?.body, 'de outro aparelho')
  assert.match(
    dom.document.body.querySelector('[aria-label="Compare versions"]')?.textContent ?? '',
    /com MINHA transcrição e mais[^]*de outro aparelho/u,
  )
})

test('a late list for the previous owner is never shown to the next one', async () => {
  const now = new Date().toISOString()

  stores.set(JSON.stringify(A), [
    {
      id: crypto.randomUUID(),
      rev: 1,
      title: 'Segredo de A',
      body: '',
      category: '',
      createdAt: now,
      updatedAt: now,
    },
  ])
  const release = Promise.withResolvers<void>()

  gate = async (scope, request) => {
    if (scope.userId === A.userId && request.kind === 'list') await release.promise
  }
  await mount(A)
  await act(() => root?.render(<PersonalNotesPage scope={B} />))
  await settle()
  release.resolve()
  await settle()
  assert.doesNotMatch(container.textContent ?? '', /Segredo de A/u)
  assert.match(container.textContent ?? '', /No notes yet/u)
})

test('an older server: no color, pin or archive is shown or sent, and notes still save', async () => {
  await mount()
  await press('New note')
  assert.equal(field('Note color'), null)
  type(field('Note text'), 'nota no servidor antigo')
  await settle()
  await press('Save')
  await settle()
  const [saved] = stores.get(JSON.stringify(A)) ?? []

  assert.ok(saved)
  assert.deepEqual(
    Object.keys(saved).filter((key) => ['color', 'pinned', 'archived'].includes(key)),
    [],
  )
  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
  assert.equal(field('Note color'), null)
  type(field('Note text'), 'editada')
  await key(field('Note text'), { key: 's', ctrlKey: true })
  await settle()
  assert.match(status(), /Saved/u)
  assert.equal(stores.get(JSON.stringify(A))?.[0]?.body, 'editada')
  assert.equal(field('Archived notes'), null, 'no archive view without the server')
})

test('a server with extras: color and pin on a new note, pinned first, archive hides it', async () => {
  extras = true
  const now = new Date().toISOString()

  stores.set(JSON.stringify(A), [
    {
      id: crypto.randomUUID(),
      rev: 1,
      title: 'Outra nota',
      body: '',
      category: '',
      color: '',
      pinned: false,
      archived: false,
      createdAt: now,
      updatedAt: now,
    },
  ])
  await mount()
  await press('New note')
  assert.ok(field('Note color'))
  type(field('Title'), 'Ideias')
  await settle()
  await press('Yellow')
  await press('Pin note')
  await press('Save')
  await settle()
  const saved = stores.get(JSON.stringify(A))?.find((note) => note.title === 'Ideias')

  assert.equal(saved?.color, 'yellow')
  assert.equal(saved?.pinned, true)
  assert.deepEqual(titles(), ['Ideias', 'Outra nota'], 'the pinned note comes first')
  assert.match(container.textContent ?? '', /Pinned/u)
  assert.equal(container.querySelector('li button')?.getAttribute('data-color'), 'yellow')

  await act(() => (container.querySelector('li button') as unknown as HTMLButtonElement).click())
  await settle()
  await press('Archive note')
  await wait(1_200)
  await settle()
  assert.equal(
    stores.get(JSON.stringify(A))?.find((note) => note.title === 'Ideias')?.archived,
    true,
  )
  await press('Close')
  await settle()
  assert.deepEqual(titles(), ['Outra nota'], 'an archived note leaves the board')
  await press('Archived notes')
  assert.deepEqual(titles(), ['Ideias'])
})

function seedBoard() {
  extras = true
  const now = new Date().toISOString()
  const note: Note = {
    id: crypto.randomUUID(),
    title: 'Férias',
    body: 'Planejamento\n'.repeat(130),
    category: 'personal',
    color: 'green',
    pinned: false,
    archived: false,
    rev: 3,
    createdAt: now,
    updatedAt: now,
  }

  stores.set(JSON.stringify(A), [note])

  return note
}

test('board actions keep the complete note, allow restoring it and respect the list switch', async () => {
  const original = seedBoard()
  const saved = () => stores.get(JSON.stringify(A))?.[0]

  await mount()
  assert.ok(container.querySelector('.is-board-grid'))
  await press('Show as list')
  assert.ok(container.querySelector('.is-board-list'))
  await press('Show as cards')
  await press('Pin note')
  await settle()
  assert.equal(saved()?.pinned, true)
  assert.equal(saved()?.body, original.body)
  assert.equal(saved()?.color, 'green')
  assert.equal(field('Note text'), null)
  await press('Archive note')
  await settle()
  assert.equal(saved()?.archived, true)
  assert.deepEqual(titles(), [])
  await press('Archived notes')
  assert.deepEqual(titles(), [original.title])
  await press('Unarchive note')
  await settle()
  await press('Back to notes')
  assert.equal(saved()?.archived, false)
  assert.deepEqual(titles(), [original.title])
  assert.equal(saved()?.body, original.body)
})

test('a changed revision refreshes the board without submitting an obsolete edit', async () => {
  const original = seedBoard()

  await mount()
  const changed = { ...original, rev: 4, title: 'Confirmado', body: 'Adicionado no celular' }

  stores.set(JSON.stringify(A), [changed])
  let writes = 0

  gate = async (_, request) => {
    if (request.kind === 'apply') writes++
  }
  await press('Pin note')
  await settle()
  assert.equal(writes, 0)
  assert.deepEqual(titles(), [changed.title])
  assert.equal(stores.get(JSON.stringify(A))?.[0]?.body, changed.body)
})
