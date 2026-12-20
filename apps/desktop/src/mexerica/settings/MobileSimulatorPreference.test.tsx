// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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

const { MobileSimulatorPreference } = await import('./MobileSimulatorPreference')
const { setMobileSimulatorEnabled, MOBILE_SIMULATOR_KEY } =
  await import('../mobile-simulator/preference')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setMobileSimulatorEnabled(true)
  ;(dom as unknown as { api?: unknown }).api = {
    mobileSimulator: () => Promise.resolve({ ok: true, value: null }),
  }
})

test('the Appearance switch starts on and saves the local preference', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(MobileSimulatorPreference)))
  const control = container.querySelector('[role="switch"]') as HTMLElement
  const phrase =
    'Shows a Mobile simulator option in project conversations, to see your iPhone or Android app next to the chat.'

  assert.equal(container.querySelector('legend')?.textContent, 'Mobile simulator')
  assert.ok(container.textContent?.includes(phrase))
  assert.equal(control.getAttribute('aria-label'), phrase)
  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem(MOBILE_SIMULATOR_KEY), 'off')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'true')
  assert.equal(dom.localStorage.getItem(MOBILE_SIMULATOR_KEY), 'on')
  await act(() => root.unmount())
})

test('the row stays hidden when this computer has no mobile simulator bridge', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  delete (dom as unknown as { api?: unknown }).api
  await act(() => root.render(createElement(MobileSimulatorPreference)))
  assert.equal(container.querySelector('fieldset'), null)
  await act(() => root.unmount())
})
