// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

dom.localStorage.setItem('nuphos.locale', 'pt-BR')

const { createRoot } = await import('react-dom/client')
const { OPEN_UPDATES } = await import('../../mexerica/desktop-updates/open')
const { SettingsNav } = await import('./SettingsNavPanel')
const { settingsNavGroups } = await import('./settingsNav')

test('search for atualização opens the updates window without selecting a Settings page', async () => {
  const container = dom.document.createElement('div')
  const selected: string[] = []
  let requests = 0
  const onOpen = () => {
    requests += 1
  }

  dom.document.body.append(container)
  dom.addEventListener(OPEN_UPDATES, onOpen)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(
        createElement(SettingsNav, {
          pages: settingsNavGroups('user'),
          groups: settingsNavGroups('user'),
          section: 'account.profile',
          onSelect: (key) => selected.push(key),
          onBack: () => undefined,
        }),
      )
    })
    const button = () =>
      [...container.querySelectorAll('button')].find(
        (item) => item.textContent === 'Buscar atualizações',
      )

    assert.equal(button(), undefined)
    const input = container.querySelector('input[type="search"]')!

    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        'atualização',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    assert.ok(button())

    await act(async () => {
      input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    assert.equal(requests, 1)
    await act(async () => button()?.click())
    assert.equal(requests, 2)
    assert.deepEqual(selected, [])
  } finally {
    dom.removeEventListener(OPEN_UPDATES, onOpen)
    await act(() => root.unmount())
    container.remove()
  }
})
