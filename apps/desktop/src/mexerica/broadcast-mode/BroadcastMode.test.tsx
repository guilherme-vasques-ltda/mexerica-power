import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { BROADCAST_MODE_STORAGE_KEY, getBroadcastMode, setBroadcastMode } =
  await import('./broadcastStore')
const { BroadcastModeSetting } = await import('./BroadcastModeSetting')
const { BroadcastModeHost } = await import('./BroadcastModeHost')

afterEach(() => {
  setBroadcastMode(false)
  dom.localStorage.clear()
  dom.document.body.innerHTML = ''
  dom.document.documentElement.removeAttribute('data-broadcast-mode')
  delete (dom as unknown as { api?: unknown }).api
})

test('settings switch toggles broadcast mode, persists in localStorage, and leaves values intact', async () => {
  const container = dom.document.createElement('div')
  const field = dom.document.createElement('input')

  field.type = 'text'
  field.value = 'alice@example.com'
  dom.document.body.append(field, container)

  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        'div',
        null,
        createElement(BroadcastModeSetting),
        createElement(BroadcastModeHost),
      ),
    ),
  )

  const toggle = container.querySelector('[role="switch"]') as HTMLButtonElement | null

  assert.ok(toggle)
  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  assert.equal(container.querySelector('[role="status"]'), null)

  await act(() => {
    toggle.click()
  })

  assert.equal(getBroadcastMode(), true)
  assert.equal(dom.localStorage.getItem(BROADCAST_MODE_STORAGE_KEY), '1')
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  assert.equal(dom.document.documentElement.getAttribute('data-broadcast-mode'), 'on')
  assert.equal(field.hasAttribute('data-broadcast-mask'), true)
  assert.equal(field.value, 'alice@example.com')

  const pill = container.querySelector('[role="status"]')

  assert.ok(pill)
  assert.match(pill.textContent ?? '', /Broadcast mode on/)

  const turnOff = pill.querySelector('button')

  assert.ok(turnOff)
  await act(() => {
    turnOff.click()
  })

  assert.equal(getBroadcastMode(), false)
  assert.equal(dom.localStorage.getItem(BROADCAST_MODE_STORAGE_KEY), null)
  assert.equal(dom.document.documentElement.hasAttribute('data-broadcast-mode'), false)
  assert.equal(field.hasAttribute('data-broadcast-mask'), false)
  assert.equal(field.value, 'alice@example.com')

  await act(() => root.unmount())
})

test('BroadcastModeHost toggles on toggle-broadcast-mode app shortcut', async () => {
  let handler: ((action: string) => void) | undefined

  Object.assign(dom, {
    api: {
      onAppShortcut: (cb: (action: string) => void) => {
        handler = cb

        return () => {
          handler = undefined
        }
      },
    },
  })

  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(BroadcastModeHost)))
  assert.ok(handler)

  await act(() => {
    handler?.('toggle-broadcast-mode')
  })
  assert.equal(getBroadcastMode(), true)
  assert.ok(container.querySelector('[role="status"]'))

  await act(() => {
    handler?.('toggle-broadcast-mode')
  })
  assert.equal(getBroadcastMode(), false)
  assert.equal(container.querySelector('[role="status"]'), null)

  await act(() => root.unmount())
  assert.equal(handler, undefined)
})
