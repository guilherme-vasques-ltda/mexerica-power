import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ComputerLink, FirstUseStep } from './readiness'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let first: { loading: boolean; ai: boolean; computer: ComputerLink; next: FirstUseStep } = {
  loading: false,
  ai: false,
  computer: 'ready',
  next: 'ai',
}
const connected: number[] = []

mock.module('./useFirstUse', () => ({ useFirstUse: () => first }))
mock.module('../../components/ui/toast', () => ({ toast: { apiError: () => {} } }))
Object.defineProperty(window, 'api', {
  configurable: true,
  value: { mexericaConnectComputer: () => Promise.resolve(connected.push(1)) },
})

const { FirstUseGuide } = await import('./FirstUseGuide')
const { createRoot } = await import('react-dom/client')

async function render() {
  const container = dom.document.createElement('div')
  let asked = 0

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(createElement(FirstUseGuide, { teamId: 'team', onConnectAi: () => asked++ })),
  )

  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((each) => each.textContent === label)

  return { container, root, button, asked: () => asked }
}

test('with no AI the first line offers to connect one, and the Bot waits at the end', async () => {
  first = { loading: false, ai: false, computer: 'ready', next: 'ai' }
  const { container, root, button, asked } = await render()

  try {
    const lines = [...container.querySelectorAll('li')].map((li) => li.textContent)

    assert.equal(lines.length, 3)
    assert.match(lines[0] ?? '', /Connect your AI/)
    assert.match(lines[2] ?? '', /Create your first Agent/)
    await act(() => button('Connect')?.click())
    assert.equal(asked(), 1)
  } finally {
    await act(() => root.unmount())
  }
})

test('with the AI ready and this computer down, its line has a button that connects it', async () => {
  first = { loading: false, ai: true, computer: 'down', next: 'computer' }
  connected.length = 0
  const { container, root, button } = await render()

  try {
    assert.match(container.textContent ?? '', /Your AI is connected/)
    assert.match(container.textContent ?? '', /This computer is not connected/)
    await act(async () => {
      button('Connect this computer')?.click()
    })
    assert.equal(connected.length, 1)
  } finally {
    await act(() => root.unmount())
  }
})

test('a computer that is still dialing shows no button, only that it is connecting', async () => {
  first = { loading: false, ai: true, computer: 'connecting', next: 'computer' }
  const { container, root, button } = await render()

  try {
    assert.match(container.textContent ?? '', /Connecting this computer…/)
    assert.equal(button('Connect this computer'), undefined)
  } finally {
    await act(() => root.unmount())
  }
})

test('nothing shows while loading or once everything is ready', async () => {
  for (const next of [
    { loading: true, ai: false, computer: 'connecting' as const, next: 'ai' as const },
    { loading: false, ai: true, computer: 'ready' as const, next: 'bot' as const },
  ]) {
    first = next
    const { container, root } = await render()

    try {
      assert.equal(container.querySelector('ol'), null)
    } finally {
      await act(() => root.unmount())
    }
  }
})
