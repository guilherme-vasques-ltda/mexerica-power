import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: dom.navigator,
})
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
})

mock.module('./useFirstUse', () => ({
  useFirstUse: () => ({ loading: false, ai: false, computer: 'ready', next: 'ai' }),
}))
mock.module('../../views/onboarding/setup/LocalAgentsStep', () => ({
  LocalAgentSetupCards: () => null,
}))
mock.module('../connect-ai/ConnectAiSection', () => ({ ConnectAiSection: () => null }))

const { ConnectAiStep } = await import('./ConnectAiStep')
const { createRoot } = await import('react-dom/client')

test('in the browser with no AI, says to connect it in the computer app', async () => {
  const page = globalThis as { mexericaNoComputer?: boolean }
  const host = dom.document.createElement('div')

  page.mexericaNoComputer = true
  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  try {
    await act(async () => root.render(createElement(ConnectAiStep, { teamId: 'team' })))
    const text = host.textContent ?? ''

    assert.match(text, /Connect your AI in the Mexerica app on a computer/)
    assert.doesNotMatch(text, /Pick how your/)
  } finally {
    await act(async () => root.unmount())
    delete page.mexericaNoComputer
  }
})
