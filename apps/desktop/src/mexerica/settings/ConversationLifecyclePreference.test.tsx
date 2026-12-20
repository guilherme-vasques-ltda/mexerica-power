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

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

const { ConversationLifecyclePreference } = await import('./ConversationLifecyclePreference')
const { CONVERSATION_LIFECYCLE_KEY, setConversationLifecycleEnabled } =
  await import('../conversation-lifecycle/preference')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setConversationLifecycleEnabled(true)
})

test('the Appearance switch starts on and saves the local preference', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(ConversationLifecyclePreference)))
  const control = container.querySelector('[role="switch"]') as HTMLElement
  const phrase = 'Shows Done for now, Snooze and the Active, Snoozed and Done filters.'

  assert.equal(container.querySelector('legend')?.textContent, 'Conversations')
  assert.ok(container.textContent?.includes(phrase))
  assert.equal(control.getAttribute('aria-label'), phrase)
  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem(CONVERSATION_LIFECYCLE_KEY), 'off')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'true')
  assert.equal(dom.localStorage.getItem(CONVERSATION_LIFECYCLE_KEY), 'on')
  await act(() => root.unmount())
})
