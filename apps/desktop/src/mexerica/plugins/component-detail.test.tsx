// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ComponentAction, ComponentStatus } from '../../../shared/mexerica/plugin-components'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')
const { ComponentDetail, ComponentTile } = await import('./ComponentTile')

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  await act(() => createRoot(container as unknown as HTMLElement).render(element))

  return container
}

const buttons = (container: { querySelectorAll: (s: string) => Iterable<unknown> }) =>
  [...container.querySelectorAll('button')].map((b) => (b as HTMLButtonElement).textContent)

test('a component not installed offers Install and its newest version', async () => {
  const actions: ComponentAction[] = []
  const status: ComponentStatus = { id: 'whatsapp-bridge', latest: '0.2.0' }
  const view = await render(
    createElement(ComponentTile, { status, onAction: (a) => actions.push(a), onOpen: () => {} }),
  )

  assert.match(view.textContent ?? '', /v0\.2\.0/u)
  const install = [...view.querySelectorAll('button')].find((b) => b.textContent === 'Install')

  await act(() => (install as unknown as HTMLButtonElement).click())
  assert.deepEqual(actions, ['install'])
})

test('an installed component with a newer version offers Update, going back and removal', async () => {
  const status: ComponentStatus = {
    id: 'whatsapp-bridge',
    installed: '0.2.0',
    previous: '0.1.0',
    latest: '0.3.0',
  }
  const view = await render(createElement(ComponentDetail, { status, onAction: () => {} }))

  assert.deepEqual(buttons(view), ['Go back to v0.1.0', 'Uninstall', 'Update'])
})

test('uninstalling asks first, and only the confirmation removes it', async () => {
  const actions: ComponentAction[] = []
  const status: ComponentStatus = { id: 'whatsapp-bridge', installed: '0.2.0', latest: '0.2.0' }
  const view = await render(
    createElement(ComponentDetail, { status, onAction: (a) => actions.push(a) }),
  )
  const find = (label: string) =>
    [...view.querySelectorAll('button')].find((b) => b.textContent === label) as unknown as {
      click: () => void
    }

  await act(() => find('Uninstall').click())
  assert.deepEqual(actions, [])
  assert.deepEqual(buttons(view), ['Cancel', 'Uninstall'])
  await act(() => find('Uninstall').click())
  assert.deepEqual(actions, ['uninstall'])
})

test('a component busy shows what it is doing and no actions', async () => {
  const status: ComponentStatus = { id: 'whatsapp-bridge', installed: '0.1.0', busy: 'update' }
  const view = await render(createElement(ComponentDetail, { status, onAction: () => {} }))

  assert.deepEqual(buttons(view), [])
  assert.match(view.textContent ?? '', /Updating…/u)
})
