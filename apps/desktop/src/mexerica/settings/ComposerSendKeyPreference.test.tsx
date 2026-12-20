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

const { ComposerSendKeyPreference } = await import('./ComposerSendKeyPreference')
const { COMPOSER_SEND_KEY_STORAGE, setComposerSendKeyMode } =
  await import('../composer-send/preference')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setComposerSendKeyMode('enter-to-send')
  dom.localStorage.clear()
})

async function mount() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(ComposerSendKeyPreference)))

  return { container, root, control: container.querySelector('[role="switch"]') as HTMLElement }
}

test('the Enter starts a new line switch starts off and saves both choices on this device', async () => {
  const { container, root, control } = await mount()

  assert.equal(container.querySelector('legend')?.textContent, 'Enter starts a new line')
  assert.equal(control.getAttribute('aria-label'), 'Enter starts a new line')
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.ok(container.textContent?.startsWith('Enter starts a new lineSend with'))
  assert.ok(container.textContent?.includes('Send now stays in the send menu.'))
  assert.ok(container.querySelector('kbd'), 'the send keys draw as keycaps')
  assert.ok(!container.textContent?.includes('{keys}'))
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'true')
  assert.equal(dom.localStorage.getItem(COMPOSER_SEND_KEY_STORAGE), 'enter-for-newline')
  await act(() => control.click())
  assert.equal(control.getAttribute('aria-checked'), 'false')
  assert.equal(dom.localStorage.getItem(COMPOSER_SEND_KEY_STORAGE), 'enter-to-send')
  await act(() => root.unmount())
})

test('another window changing the choice moves the switch', async () => {
  const { root, control } = await mount()

  dom.localStorage.setItem(COMPOSER_SEND_KEY_STORAGE, 'enter-for-newline')
  await act(() => {
    dom.dispatchEvent(new dom.StorageEvent('storage', { key: COMPOSER_SEND_KEY_STORAGE }))
  })
  assert.equal(control.getAttribute('aria-checked'), 'true')
  await act(() => root.unmount())
})

test('the switch keeps the choice for this session when storage refuses the write', async () => {
  const { root, control } = await mount()
  const storage = dom.localStorage
  const setItem = storage.setItem

  storage.setItem = () => {
    throw new Error('quota')
  }
  try {
    await act(() => control.click())
    assert.equal(control.getAttribute('aria-checked'), 'true')
  } finally {
    storage.setItem = setItem
  }
  await act(() => root.unmount())
})
