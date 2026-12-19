import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

let offered = true
const toasts: string[] = []

mock.module('./use-private-room', () => ({
  usePrivateCapabilities: () => ({ privateRooms: offered }),
}))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [{ sessionId: 'bot-1', runtimeId: 'local_u1_mac-1' }] }),
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (title: string) => toasts.push(title),
    error: (title: string) => toasts.push(title),
  },
}))

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Call = [string, ...unknown[]]
const calls: Call[] = []
const thread: { role: string; text: string }[] = []
let needsConfirmation = false
let hostName = 'Mac do escritório'
let fingerprint = 'AB12'
/** Main's answer to the next create: the key it finds may not be the one shown. */
let createFails: string | null = null

Object.assign(dom, {
  api: {
    mexericaPrivateHost: async (...args: unknown[]) => {
      calls.push(['host', ...args])

      return {
        deviceId: 'mac-2',
        name: hostName,
        fingerprint,
        needsConfirmation,
      }
    },
    mexericaPrivateCreate: async (...args: unknown[]) => {
      calls.push(['create', ...args])
      if (createFails) {
        const code = createFails

        createFails = null
        throw new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code })}`)
      }

      return { room: 'room-1' }
    },
    mexericaPrivateSend: async (room: string, text: string) => {
      calls.push(['send', room, text])
      thread.push({ role: 'user', text }, { role: 'assistant', text: 'resposta' })

      return { ok: true }
    },
    mexericaPrivateRead: async (_room: string, after: number) => ({
      messages: thread.slice(after),
      nextAfter: thread.length,
      bad: 0,
    }),
  },
})

const { IncognitoSidePanel, IncognitoToggle } = await import('./Incognito')
const { setIncognitoPanel } = await import('./incognito-panel')
const { createRoot } = await import('react-dom/client')

async function mount() {
  const container = dom.document.createElement('div')

  dom.document.body.appendChild(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(
        'div',
        null,
        createElement(IncognitoToggle, { bot: 'bot-1' }),
        createElement(IncognitoSidePanel, { teamId: 't1', bot: 'bot-1' }),
      ),
    )
  })

  return { container, root }
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

test('no Incognito button where the server offers none', async () => {
  offered = false
  const { container, root } = await mount()

  assert.equal(container.querySelector('[data-incognito-toggle]'), null)
  await act(() => root.unmount())
  offered = true
})

test('the button opens the side chat with no ceremony when the Bot runs on this computer', async () => {
  calls.length = 0
  const { container, root } = await mount()
  const toggle = container.querySelector('[data-incognito-toggle]') as unknown as HTMLElement

  assert.ok(toggle)
  await act(async () => toggle.click())
  await settle()

  assert.ok(container.querySelector('[data-incognito-panel="side"]'))
  assert.deepEqual(calls, [
    ['host', 'local_u1_mac-1'],
    ['create', 'bot-1', 'local_u1_mac-1', undefined],
  ])

  const field = container.querySelector('textarea') as unknown as HTMLTextAreaElement
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set as (
    value: string,
  ) => void

  await act(async () => {
    setter.call(field, 'oi')
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  await act(async () => {
    field.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event,
    )
  })
  await settle()

  assert.deepEqual(calls.at(-1), ['send', 'room-1', 'oi'])
  assert.match(container.textContent ?? '', /resposta/)

  // Closed and opened again, the same chat comes back without a new room.
  await act(async () => setIncognitoPanel({ bot: null }))
  assert.equal(container.querySelector('[data-incognito-panel]'), null)
  await act(async () => setIncognitoPanel({ bot: 'bot-1' }))
  await settle()
  assert.equal(calls.filter(([name]) => name === 'create').length, 1)
  assert.match(container.textContent ?? '', /resposta/)
  await act(() => root.unmount())
})

test('a Bot on another computer asks once for its code before any room exists', async () => {
  calls.length = 0
  thread.length = 0
  needsConfirmation = true
  const { container, root } = await mount()
  const panel = () => container.querySelector('[data-incognito-panel]')

  // A fresh start: forget the room from the test before.
  await act(async () => setIncognitoPanel({ bot: 'bot-1' }))
  const fresh = [...container.querySelectorAll('button')].find(
    (button) => button.getAttribute('aria-label') === 'New incognito chat',
  ) as unknown as HTMLElement

  await act(async () => fresh.click())
  await settle()

  assert.ok(panel())
  assert.match(container.textContent ?? '', /AB12/)
  assert.equal(calls.filter(([name]) => name === 'create').length, 0)

  const matches = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'The code matches',
  ) as unknown as HTMLElement

  await act(async () => matches.click())
  await settle()
  assert.deepEqual(calls.at(-1), [
    'create',
    'bot-1',
    'local_u1_mac-1',
    { deviceId: 'mac-2', fingerprint: 'AB12' },
  ])
  assert.doesNotMatch(container.textContent ?? '', /AB12/)
  assert.deepEqual(toasts, [])
  await act(() => root.unmount())
  needsConfirmation = false
})

test('a key swapped after the code was shown asks again with the new code, never opens', async () => {
  calls.length = 0
  toasts.length = 0
  needsConfirmation = true
  hostName = ''
  const { container, root } = await mount()
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(
      (item) => item.textContent === label || item.getAttribute('aria-label') === label,
    ) as unknown as HTMLElement

  await act(async () => setIncognitoPanel({ bot: 'bot-1' }))
  await act(async () => button('New incognito chat').click())
  await settle()

  // No name: a plain one, never the device id.
  assert.match(container.textContent ?? '', /Bot computer/)
  assert.doesNotMatch(container.textContent ?? '', /mac-2/)

  // Between showing AB12 and the click, main finds another key.
  createFails = 'private_needs_confirmation'
  fingerprint = 'CD34'
  await act(async () => button('The code matches').click())
  await settle()

  assert.deepEqual(calls.slice(-2), [
    ['create', 'bot-1', 'local_u1_mac-1', { deviceId: 'mac-2', fingerprint: 'AB12' }],
    ['host', 'local_u1_mac-1'],
  ])
  assert.match(container.textContent ?? '', /The code changed/)
  assert.match(container.textContent ?? '', /CD34/)
  assert.ok(container.querySelector('[data-incognito-panel]'))
  assert.deepEqual(toasts, [])

  await act(async () => button('The code matches').click())
  await settle()
  assert.deepEqual(calls.at(-1), [
    'create',
    'bot-1',
    'local_u1_mac-1',
    { deviceId: 'mac-2', fingerprint: 'CD34' },
  ])
  assert.doesNotMatch(container.textContent ?? '', /CD34/)
  await act(() => root.unmount())
  needsConfirmation = false
  hostName = 'Mac do escritório'
  fingerprint = 'AB12'
})
