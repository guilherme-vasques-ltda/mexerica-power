import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { CatalogRows } = await import('./CatalogRows')
const { createRoot } = await import('react-dom/client')

const card = (i: number) => ({
  key: `c${String(i)}`,
  name: `Card ${String(i)}`,
  connected: false,
  shared: false,
  node: createElement('div', { key: i, 'data-card': i }, `Card ${String(i)}`),
})

async function render(cards: number, loading = false) {
  const container = dom.document.createElement('div')

  container.setAttribute('style', 'overflow-y: auto; height: 600px')
  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(CatalogRows, {
        blocks: [
          {
            id: 'social',
            title: 'Social media',
            cards: Array.from({ length: cards }, (_, i) => card(i)),
          },
        ],
        loading,
      }),
    ),
  )

  return { container, unmount: () => act(() => root.unmount()) }
}

test('a short list draws every card under its title, three to a row by default', async () => {
  const view = await render(10)

  assert.equal(view.container.querySelectorAll('[data-card]').length, 10)
  assert.ok(view.container.textContent?.includes('Social media'))
  assert.match(
    view.container.querySelector('.grid')?.getAttribute('style') ?? '',
    /repeat\(3, minmax\(0, 1fr\)\)/u,
  )
  assert.equal(view.container.querySelector('[data-skeleton]'), null)
  await view.unmount()
})

test('a long list draws only some rows, and keeps the height of all of them', async () => {
  const view = await render(500)
  const drawn = view.container.querySelectorAll('[data-card]').length
  const list = view.container.querySelector('.relative')

  assert.ok(drawn < 500, `drew ${String(drawn)} of 500`)
  assert.ok(
    Number.parseInt(list?.getAttribute('style')?.match(/height: (\d+)/u)?.[1] ?? '0', 10) > 5000,
  )
  await view.unmount()
})

test('while the catalog is on its way, placeholders hold its place after what is known', async () => {
  const view = await render(8, true)

  assert.equal(view.container.querySelectorAll('[data-card]').length, 8)
  assert.ok(view.container.querySelectorAll('[data-skeleton]').length > 0)
  await view.unmount()
})
