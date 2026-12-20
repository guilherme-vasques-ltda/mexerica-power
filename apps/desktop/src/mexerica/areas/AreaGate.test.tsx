import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent', 'localStorage'])
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value:
      typeof Reflect.get(dom, name) === 'function'
        ? (Reflect.get(dom, name) as (...args: unknown[]) => unknown).bind(dom)
        : Reflect.get(dom, name),
  })
Object.defineProperty(globalThis, 'Event', { configurable: true, writable: true, value: dom.Event })

const { AreaGate } = await import('./AreaOff')
const { AreaTiles } = await import('../plugins/AreaTiles')
const { createRoot } = await import('react-dom/client')

test('turning People off on the Plugins page dims its card, hides it and keeps it one click away; others stay', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement('div', null, [
        createElement(AreaTiles, { key: 'plugins', userId: 'ana' }),
        createElement(
          AreaGate,
          { key: 'people', userId: 'ana', area: 'people', name: 'People' },
          createElement('p', null, 'people page'),
        ),
        createElement(
          AreaGate,
          { key: 'notes', userId: 'ana', area: 'notes', name: 'Notes' },
          createElement('p', null, 'notes page'),
        ),
      ]),
    ),
  )

  try {
    const toggle = (label: string) =>
      container.querySelector(
        `[role="switch"][aria-label="${label}"]`,
      ) as unknown as HTMLButtonElement

    assert.equal(toggle('People').getAttribute('aria-checked'), 'true')
    assert.match(container.textContent, /people page/u)
    await act(() => toggle('People').click())
    assert.equal(toggle('People').getAttribute('aria-checked'), 'false')
    assert.deepEqual(
      [...container.querySelectorAll('article[data-off] .plugin-tile-name')].map(
        (el) => el.textContent,
      ),
      ['People'],
    )
    assert.doesNotMatch(container.textContent, /people page/u)
    assert.match(container.textContent, /People is turned off/u)
    assert.match(container.textContent, /notes page/u)
    const turnOn = [...container.querySelectorAll('button')].find(
      (el) => el.textContent?.trim() === 'Turn on',
    ) as unknown as HTMLButtonElement

    await act(() => turnOn.click())
    assert.match(container.textContent, /people page/u)
    assert.equal(toggle('People').getAttribute('aria-checked'), 'true')
  } finally {
    await act(() => root.unmount())
    container.remove()
    dom.localStorage.clear()
  }
})
