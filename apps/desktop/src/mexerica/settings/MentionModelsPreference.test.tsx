import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { MentionModelsPreference } = await import('./MentionModelsPreference')
const { setMentionModelsEnabled, MENTION_MODELS_KEY } = await import('../mention/preference')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setMentionModelsEnabled(true)
})

test('the Suggest models in @ switch starts on and saves the local preference', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(MentionModelsPreference)))
  const control = container.querySelector('[role="switch"]') as HTMLElement
  const phrase = 'Show the team’s models when you type @ in a message.'

  assert.equal(container.querySelector('legend')?.textContent, 'Suggest models in @')
  assert.ok(container.textContent?.includes(phrase))
  assert.equal(control.getAttribute('aria-label'), phrase)
  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem(MENTION_MODELS_KEY), 'off')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'true')
  assert.equal(dom.localStorage.getItem(MENTION_MODELS_KEY), 'on')
  await act(() => root.unmount())
})
