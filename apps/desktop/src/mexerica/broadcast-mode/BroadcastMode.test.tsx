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
const { setStorageAccount } = await import('../../app/accountStorage')
const { BROADCAST_MODE_STORAGE_KEY, getBroadcastMode, setBroadcastMode } =
  await import('./broadcastStore')
const { BroadcastModeSetting } = await import('./BroadcastModeSetting')
const { BroadcastModeHost } = await import('./BroadcastModeHost')
const { broadcastTermsKey, saveBroadcastTerms } = await import('./broadcastTermsStore')

afterEach(() => {
  setBroadcastMode(false)
  setStorageAccount(null)
  dom.localStorage.clear()
  dom.document.body.innerHTML = ''
  dom.document.documentElement.removeAttribute('data-broadcast-mode')
  delete (dom as unknown as { api?: unknown }).api
})

test('custom terms are editable by label, leave the DOM while sharing, and return when turned off', async () => {
  setStorageAccount('profile-a@example.invalid')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(BroadcastModeSetting)))
  const editor = container.querySelector('textarea')!
  const label = container.querySelector('label')!
  const setValue = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!

  assert.equal(label.htmlFor, editor.id)
  assert.ok(dom.document.getElementById(editor.getAttribute('aria-describedby')!))
  await act(() => {
    setValue.call(editor, '  Aster North\nASTER NORTH  ')
    editor.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await act(() => container.querySelector('button[type="submit"]')!.click())
  assert.equal(dom.localStorage.getItem(broadcastTermsKey()!), 'Aster North')
  assert.equal(editor.value, 'Aster North')

  await act(() => setBroadcastMode(true))
  assert.equal(container.querySelector('textarea'), null)
  assert.doesNotMatch(container.textContent!, /Aster North/)
  assert.match(container.textContent!, /Turn off broadcast mode to view or edit your list/)
  assert.equal(saveBroadcastTerms(broadcastTermsKey()!, 'Replacement'), 'failed')

  await act(() => setBroadcastMode(false))
  assert.equal(container.querySelector('textarea')!.value, 'Aster North')
  await act(() => root.unmount())
})

test('an open window refreshes the current profile masks when another window saves', async () => {
  setStorageAccount('same-user@backend-a.example.invalid')
  const profileA = broadcastTermsKey()!

  assert.equal(saveBroadcastTerms(profileA, 'Aster North'), 'saved')
  setStorageAccount('same-user@backend-b.example.invalid')
  const profileB = broadcastTermsKey()!

  assert.equal(saveBroadcastTerms(profileB, 'Oval South'), 'saved')
  setStorageAccount('same-user@backend-a.example.invalid')
  assert.equal(saveBroadcastTerms(profileA, 'x'.repeat(121)), 'invalid')
  setBroadcastMode(true)

  const container = dom.document.createElement('div')

  container.innerHTML =
    '<p id="aster">Aster North</p><p id="oval">Oval South</p><input value="Oval South" />'
  dom.document.body.append(container)
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(() => root.render(createElement(BroadcastModeHost)))
  const masked = (selector: string) =>
    container.querySelector(selector)?.hasAttribute('data-broadcast-mask')

  assert.equal(masked('#aster'), true)
  assert.equal(masked('#oval'), false)
  assert.equal(masked('input'), false)

  await act(() => {
    dom.localStorage.setItem(profileA, 'Oval South')
    dom.dispatchEvent(new dom.StorageEvent('storage', { key: profileA, newValue: 'Oval South' }))
  })
  assert.equal(masked('#aster'), false)
  assert.equal(masked('#oval'), true)
  assert.equal(masked('input'), true)
  assert.equal(container.querySelector('input')?.value, 'Oval South')

  await act(() => {
    dom.localStorage.setItem(profileA, 'Aster North')
    dom.dispatchEvent(new dom.StorageEvent('storage', { key: profileA, newValue: 'Aster North' }))
    setStorageAccount('same-user@backend-b.example.invalid')
  })
  assert.equal(masked('#aster'), false)
  assert.equal(masked('#oval'), true)
  await act(() => setStorageAccount(null))
  assert.equal(masked('#aster'), false)
  assert.equal(masked('#oval'), false)
  await act(() => root.unmount())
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
