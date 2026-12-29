import assert from 'node:assert/strict'

import { test } from 'bun:test'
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

const { LiveReplyPreference } = await import('./LiveReplyPreference')
const { LIVE_REPLY_KEY } = await import('../live-reply/preference')
const { createRoot } = await import('react-dom/client')

test('the Appearance switch starts on and saves on this device', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(LiveReplyPreference)))
  const control = container.querySelector('[role="switch"]') as unknown as HTMLElement

  assert.equal(container.querySelector('legend')?.textContent, 'Replies as they are written')
  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem(LIVE_REPLY_KEY), 'off')
  await act(() => root.unmount())
})
