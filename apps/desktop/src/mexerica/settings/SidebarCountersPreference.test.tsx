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

const { SidebarCountersPreference } = await import('./SidebarCountersPreference')
const { setSidebarStatusCounters, SIDEBAR_STATUS_COUNTERS_KEY } =
  await import('../home/sidebarStatusPreference')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setSidebarStatusCounters(true)
})

test('the Appearance switch starts on and saves the local preference', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(SidebarCountersPreference)))
  const control = container.querySelector('[role="switch"]') as HTMLElement
  const phrase = 'Shows how many conversations wait for you and how many failed.'

  assert.equal(container.querySelector('legend')?.textContent, 'Sidebar')
  assert.ok(container.textContent?.includes(phrase))
  assert.equal(control.getAttribute('aria-label'), phrase)
  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem(SIDEBAR_STATUS_COUNTERS_KEY), 'off')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'true')
  assert.equal(dom.localStorage.getItem(SIDEBAR_STATUS_COUNTERS_KEY), 'on')
  await act(() => root.unmount())
})
