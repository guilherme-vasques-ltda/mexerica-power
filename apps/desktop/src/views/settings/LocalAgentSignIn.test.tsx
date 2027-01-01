import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { LocalAgentLoginState } from '../../api'
import type { ReactNode } from 'react'

mock.module('../../components/Modal', () => ({
  Modal: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: mock(), error: mock() },
}))

let localState: LocalAgentLoginState

mock.module('../../hooks/useLocalRuntimeState', () => ({
  useLocalRuntimeState: () => ({ codexLogin: localState }),
}))

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
browser.Event = dom.Event
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { LocalAgentSignIn } = await import('./LocalAgentSignIn')

async function exercise(succeeds: boolean) {
  const request = Promise.withResolvers<void>()
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const show = () =>
    act(() => root.render(createElement(LocalAgentSignIn, { initiallyOpen: true })))
  const content = () => container.textContent ?? ''

  localState = { state: 'idle' }
  Object.assign(dom, {
    api: {
      localRuntimeApplyApiKey: () => request.promise,
      localRuntimeStartCodexLogin: () => {
        localState = { state: 'connected' }

        return Promise.resolve()
      },
    },
  })
  try {
    await show()
    await act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Access key')
        ?.click(),
    )
    const field = container.querySelector('input')

    assert.ok(field, content())
    await act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(
        field,
        `sk-${'x'.repeat(26)}`,
      )
      field.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await act(() => container.querySelector('form')?.requestSubmit())

    localState = { state: 'connected' }
    await show()
    assert.match(content(), /Saving…/)
    assert.doesNotMatch(content(), /API key saved|is connected/)
    assert.equal(container.querySelector('button[type="submit"]')?.disabled, true)

    await act(() => {
      if (succeeds) request.resolve()
      else request.reject(new Error('Test refusal'))
    })
    if (succeeds) {
      assert.match(content(), /API key saved/)
      assert.match(content(), /The connection is checked on the first request/)
      assert.doesNotMatch(content(), /is connected/)

      return
    }

    assert.doesNotMatch(content(), /API key saved|is connected/)
    localState = { state: 'failed', error: 'Test refusal' }
    await show()
    await act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.role === 'radio' && button.textContent?.includes('ChatGPT'))
        ?.click(),
    )
    await act(() =>
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Sign in with Codex')
        ?.click(),
    )
    assert.match(content(), /Codex is connected/)
    assert.doesNotMatch(content(), /API key saved/)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
}

test('waits for the local key-save result before announcing success', () => exercise(true))
test('a rejected local key does not affect the next account sign-in', () => exercise(false))
