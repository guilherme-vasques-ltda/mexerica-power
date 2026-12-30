// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { UserInfo } from '../types'
import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy(
    { apiUrlSync: () => 'https://api.example.com' },
    { get: (own, name) => Reflect.get(own, name) ?? (() => Promise.resolve(null)) },
  ),
})
// Its icons come from a Vite glob, which bun does not have.
mock.module('../mexerica/AppIconPicker', () => ({ AppIconPicker: () => null }))

const { createRoot } = await import('react-dom/client')
const { Modal } = await import('../components/Modal')
const { SettingsPage } = await import('./SettingsPage')

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const noop = () => {}
const host = document.createElement('div')

document.body.append(host)
const root = createRoot(host)
let closed: string[] = []

const open = (over?: ReactNode) =>
  act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <SettingsPage
          onClose={() => closed.push('settings')}
          team={undefined}
          user={{ id: 'u1', name: 'Mei', email: 'mei@example.com' } as UserInfo}
          // No section of its own, so only the page around it is drawn.
          initialSection="workspace.none"
          onUserUpdated={noop}
          onTeamUpdated={noop}
          onTeamRemoved={noop}
          onSignOut={noop}
        />
        {over}
      </QueryClientProvider>,
    ),
  )
const escapeFrom = (target: Element | null) =>
  act(async () => {
    target?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
  })

afterEach(async () => {
  await act(async () => root.render(null))
  closed = []
})

test('Escape closes Settings, unless something on the page already took the key', async () => {
  const take = (event: Event) => event.preventDefault()

  await open()
  host.addEventListener('keydown', take)
  await escapeFrom(host)
  host.removeEventListener('keydown', take)
  assert.deepEqual(closed, [])
  await escapeFrom(host)
  assert.deepEqual(closed, ['settings'])
})

test('Escape in a dialog over Settings closes only the dialog', async () => {
  await open(
    <Modal open title="Rename" onClose={() => closed.push('dialog')}>
      <input data-dialog-field="" />
    </Modal>,
  )
  await escapeFrom(document.querySelector('[data-dialog-field]'))
  assert.deepEqual(closed, ['dialog'])
})

// macOS sends the press that ends an IME composition twice, the second time as a plain Escape.
const escapeAt = (timeStamp: number, composing: boolean) =>
  act(async () => {
    const event = new dom.KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    const init = { timeStamp, isComposing: composing, keyCode: composing ? 229 : 27 }

    for (const [key, value] of Object.entries(init)) Object.defineProperty(event, key, { value })
    document.body.dispatchEvent(event as never)
  })

test('IME Escape and its replay leave Settings open until the next press', async () => {
  await open()
  await escapeAt(1000, true)
  await escapeAt(1000, false)
  assert.deepEqual(closed, [])
  await escapeAt(1060, false)
  assert.deepEqual(closed, ['settings'])
})
test('IME Escape keeps the top dialog and Settings open', async () => {
  await open(
    <Modal open title="Rename" onClose={() => closed.push('dialog')}>
      <input />
    </Modal>,
  )
  await escapeAt(2000, true)
  await escapeAt(2000, false)
  assert.deepEqual(closed, [])
  await escapeAt(2060, false)
  assert.deepEqual(closed, ['dialog'])
})
