import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Message } from '../components/agent/panel/model'

const { normalizePersistedPart } = await import('../components/agent/panel/persistence')
const { toPersistedMessages, toUiMessages } = await import('../components/agent/panel/toUiMessages')
const { UserMessage } = await import('../components/agent/panel/UserMessage')
const { cloudSetupHandoffPart, cloudSetupInstruction, cloudSetupVisibleText } =
  await import('./cloud-setup-handoff')

const handoff = cloudSetupHandoffPart(
  'huawei',
  'team-1',
  { installed: true, command: 'hcloud', path: '/usr/local/bin/hcloud', version: '3.2.8' },
  { deviceId: 'device-1', label: 'My laptop' },
)
const visible = cloudSetupVisibleText('huawei')
const message: Message = {
  id: 'm1',
  role: 'user',
  parts: [{ type: 'text', text: visible }, handoff],
}
const HIDDEN = [
  'local_exec',
  'create_connector',
  'team-1',
  'device-1',
  '/usr/local/bin/hcloud',
  'hcloud',
  'Nuphos',
]

test('the request carries the visible line and the instruction as a data part, never as text', () => {
  const [sent] = toUiMessages([message]) as {
    parts: { type: string; text?: string; data?: unknown }[]
  }[]

  assert.deepEqual(
    sent!.parts.map((part) => part.type),
    ['text', 'data-model-context'],
  )
  assert.equal(sent!.parts[0]!.text, visible)
  assert.deepEqual(sent!.parts[1]!.data, { text: cloudSetupInstruction(handoff) })
})

test('the part survives a save and reload, and an unknown or damaged one is dropped', () => {
  const [saved] = toPersistedMessages([message])

  assert.deepEqual(saved!.parts.map(normalizePersistedPart)[1], handoff)
  assert.equal(normalizePersistedPart({ type: 'cloud-setup-handoff', provider: 'aws' }), null)
  assert.equal(normalizePersistedPart({ type: 'some-future-part', data: 1 }), null)
})

test('the chat draws only the visible line: no id, path, command or tool name', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
    cancelAnimationFrame: clearTimeout,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(createElement(UserMessage, { message }))
  })
  const shown = container.textContent ?? ''

  assert.ok(shown.includes(visible))
  for (const secret of HIDDEN) assert.ok(!shown.includes(secret), secret)
  await act(async () => root.unmount())
})

test('a conversation copied from the server keeps the model-context part and still hides it', () => {
  const part = { type: 'data-model-context', data: { text: cloudSetupInstruction(handoff) } }

  assert.deepEqual(normalizePersistedPart(part), part)
  assert.equal(normalizePersistedPart({ type: 'data-model-context', data: {} }), null)
  const [sent] = toUiMessages([
    { id: 'm2', role: 'user', parts: [{ type: 'text', text: visible }, part] } as Message,
  ]) as {
    parts: unknown[]
  }[]

  assert.deepEqual(sent!.parts[1], part)
})
