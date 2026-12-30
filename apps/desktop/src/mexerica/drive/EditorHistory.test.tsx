import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DriveDoc } from './contract'
import type { Session } from './EditorSession'
import type { ReactNode } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: dom.localStorage })

const at = '2026-12-20T12:00:00.000Z'
const head: DriveDoc = {
  id: 'doc',
  scope: 'personal',
  title: 'Contrato novo',
  content: 'Prazo de 45 dias.\nFim.',
  folder: 'Clientes',
  template: false,
  version: 3,
  sequence: 7,
  updatedAt: at,
  ownerId: 'owner',
  canEdit: true,
  canManage: true,
  canPublish: true,
  archived: false,
  grants: [],
  versions: [2, 1].map((version) => ({ version, createdAt: at, author: 'Bia', title: 'Contrato' })),
  comments: [],
} as DriveDoc
const old = { ...head, version: 2, title: 'Contrato', content: 'Prazo de 30 dias.\nFim.' }

const choices = { users: [{ id: '6b352d8ad7e9884291d210e8', name: 'Ana' }], groups: [], bots: [] }

let read: () => Promise<DriveDoc>
const errors: string[] = []
const updates: unknown[] = []
let closed = 0
const close = () => {
  closed += 1
}

mock.module('./client', () => ({ readDocument: async () => read() }))
mock.module('../../components/ui/toast', () => ({
  toast: { error: (text: string) => errors.push(text) },
}))
mock.module('../../components/Modal', () => ({
  Modal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
    open ? <button onClick={onConfirm}>Confirm</button> : null,
}))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    options: { value: string; label: string }[]
    disabled: boolean
    onValueChange: (value: string) => void
  }) =>
    props.options.map((option) => (
      <button
        key={option.value}
        disabled={props.disabled}
        onClick={() => props.onValueChange(option.value)}
      >
        {option.label}
      </button>
    )),
}))

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { History } = await import('./EditorHistory')
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

dom.document.body.append(container)

async function open(changes: Partial<Session> = {}) {
  const session = {
    head,
    draft: head,
    dirty: false,
    pending: null,
    editable: true,
    ready: true,
    update: async (...input: unknown[]) => updates.push(input) > 0,
    ...changes,
  } as unknown as Session

  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <CurrentUserContext value={{ id: 'me', name: 'Eu mesma', username: 'eu', email: '' }}>
        <History session={session} choices={choices} teamId="team" close={close} />
      </CurrentUserContext>,
    ),
  )
}
const text = () => container.textContent ?? ''
const button = (label: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent?.startsWith(label))
const click = (label: string) => act(async () => button(label)!.click())
const marks = () => [...container.querySelectorAll('del, ins')].map((mark) => mark.textContent)

afterEach(async () => {
  await act(async () => root.unmount())
  dom.localStorage.clear()
  errors.length = 0
  updates.length = 0
  closed = 0
})

test('choosing a version marks only the words that changed, with the title and a count, and restores it', async () => {
  read = async () => old
  await open()
  assert.match(text(), /Current version · v3/)
  assert.match(button('v2')?.textContent ?? '', /Bia · Contrato/)
  await click('v2')
  assert.match(text(), /What changed from version 2 to the current version/)
  assert.match(text(), /Changed lines: 2 · new: 0 · removed: 0/)
  assert.deepEqual(marks(), ['novo', '30', '45'])
  await click('Restore version')
  await click('Confirm')
  assert.deepEqual(updates, [
    [
      {
        action: 'edit',
        title: 'Contrato',
        folder: 'Clientes',
        content: old.content,
        template: false,
      },
      true,
    ],
  ])
  assert.equal(closed, 1)
})

test('a version names its author, never by id', async () => {
  const versions = ['6b352d8ad7e9884291d210e8', '6b352df6d7e9884291d210ef'].map(
    (author, index) => ({ version: 2 - index, createdAt: at, author, title: 'Contrato' }),
  )

  versions.push({ version: 0, createdAt: at, author: 'me', title: 'Contrato' })
  await open({ head: { ...head, versions } })
  assert.match(button('v2')?.textContent ?? '', /Ana · Contrato/)
  assert.match(button('v1')?.textContent ?? '', /Former member · Contrato/)
  assert.match(button('v0')?.textContent ?? '', /Eu mesma · Contrato/)
  assert.doesNotMatch(text(), /6b352d/)
})

test('unsaved text is compared as the draft, and a folder change shows', async () => {
  read = async () => old
  await open({
    dirty: true,
    draft: { title: 'Contrato', folder: 'Arquivo', content: old.content, template: true },
  })
  assert.match(text(), /Your draft/)
  await click('v2')
  assert.match(text(), /What changed from version 2 to your draft/)
  assert.match(text(), /Changed lines: 1 · new: 0 · removed: 0/)
  assert.match(text(), /\/Clientes.*\/Arquivo · Template/)
})

test('a version equal to the text says so and cannot be restored', async () => {
  read = async () => ({ ...head, version: 2 })
  await open()
  await click('v2')
  assert.match(text(), /The two versions are the same\./)
  assert.equal(button('Restore version')?.disabled, true)
})

test('loading, a failed read and read-only access', async () => {
  const pending = Promise.withResolvers<DriveDoc>()

  read = () => pending.promise
  await open({ editable: false })
  assert.equal(button('Restore version'), undefined)
  await click('v2')
  assert.match(text(), /Loading…/)
  await act(async () => pending.reject(new Error('offline')))
  assert.deepEqual(errors, ['Could not load this version'])
  assert.deepEqual(marks(), [])
  read = async () => old
  await click('v2')
  assert.deepEqual(marks(), ['novo', '30', '45'])
  assert.equal(button('Restore version'), undefined)
})

test('markup in a document is shown as text and the color-blind colors are followed', async () => {
  dom.localStorage.setItem('mexerica.turnChanges.colorBlind', 'on')
  read = async () => ({ ...old, content: '<img src=x> 30' })
  await open({ draft: { ...head, content: '<img src=x> 45' } })
  await click('v2')
  assert.equal(container.querySelector('img'), null)
  assert.match(text(), /<img src=x> 30/)
  assert.match(container.querySelector('ins')?.className ?? '', /bg-diff-added/)
})
