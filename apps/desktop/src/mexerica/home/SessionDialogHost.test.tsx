import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BotSection, BotSectionsEdit } from './sections'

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

const edits: BotSectionsEdit[] = []
const toasts: string[] = []
let sections: BotSection[] = []

mock.module('./useBotSections', () => ({
  useBotSections: () => ({
    ready: true,
    sections,
    edit: (change: BotSectionsEdit) => {
      edits.push(change)

      return Promise.resolve()
    },
  }),
}))
mock.module('../../components/ui/toast', () => ({
  toast: { error: (title: string) => toasts.push(title), apiError: () => {} },
}))

const { SessionDialogHost } = await import('./SessionDialogHost')
const { openSessionDialog } = await import('./sessionDialogs')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  edits.length = 0
  toasts.length = 0
  sections = [{ id: 's1', name: 'Loja', collapsed: false, sessionIds: ['a', 'b'] }]
  openSessionDialog(null)
  dom.document.body.innerHTML = ''
})

async function mount(listed = ['a']) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(SessionDialogHost, { listed: new Set(listed) })))

  return { unmount: () => act(() => root.unmount()) }
}

const field = () => dom.document.querySelector('input') as unknown as HTMLInputElement
const button = (label: string) =>
  [...dom.document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined

async function type(value: string) {
  const input = field()
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('a new Session is made with the name typed, trimmed, and the Bot it was asked from', async () => {
  const view = await mount()

  await act(async () => openSessionDialog({ kind: 'create', teamId: 't1', withSessionId: 'a' }))
  await settle()
  await type('  Clientes ')
  await act(async () => button('Create')?.click())
  assert.equal(edits.length, 1)
  assert.deepEqual(
    { ...edits[0], id: 'x' },
    {
      kind: 'create',
      id: 'x',
      name: 'Clientes',
      sessionIds: ['a'],
    },
  )
  assert.match((edits[0] as { id: string }).id, /^[\w-]{1,64}$/u)
  await view.unmount()
})

test('a name another Session already has is refused before anything is sent', async () => {
  const view = await mount()

  await act(async () => openSessionDialog({ kind: 'create', teamId: 't1' }))
  await settle()
  await type('loja')
  await act(async () => button('Create')?.click())
  assert.deepEqual(edits, [])
  assert.deepEqual(toasts, ['A group with this name already exists'])
  await view.unmount()
})

test('renaming keeps the Session and changes only its name', async () => {
  const view = await mount()

  await act(async () => openSessionDialog({ kind: 'rename', teamId: 't1', section: sections[0] }))
  await settle()
  assert.equal(field().value, 'Loja')
  await type('Lojinha')
  await act(async () => button('Save')?.click())
  assert.deepEqual(edits, [{ kind: 'rename', id: 's1', name: 'Lojinha' }])
  await view.unmount()
})

test('deleting says how many listed Bots go back to My Bots, and deletes only the Session', async () => {
  const view = await mount(['a'])

  await act(async () => openSessionDialog({ kind: 'delete', teamId: 't1', section: sections[0] }))
  await settle()
  assert.ok(dom.document.body.textContent?.includes('Delete the group Loja?'))
  assert.ok(
    dom.document.body.textContent?.includes(
      'The Agent goes back to My Agents. No Agent is deleted',
    ),
  )
  await act(async () => button('Delete')?.click())
  await settle()
  assert.deepEqual(edits, [{ kind: 'delete', id: 's1' }])
  await view.unmount()
})
