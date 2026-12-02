// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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

const { ListSearchField } = await import('./ListSearchField')
const { SidebarSearchButton } = await import('../../components/session-search/SidebarSearchButton')
const { takeSearchSource } = await import('../../components/session-search/searchSource')
const { createRoot } = await import('react-dom/client')

async function render(node: Parameters<typeof createElement>[0], onSearch: () => void) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(node, { onSearch })))

  return {
    button: container.querySelector('button'),
    unmount: () => act(() => root.unmount()),
  }
}

test('the list search field has the name of the search button it replaces', async () => {
  const noop = () => undefined
  const old = await render(SidebarSearchButton, noop)
  const field = await render(ListSearchField, noop)

  try {
    assert.ok(field.button?.getAttribute('aria-label'))
    assert.equal(field.button?.getAttribute('aria-label'), old.button?.getAttribute('aria-label'))
    assert.ok(field.button?.hasAttribute('data-search-trigger'))
  } finally {
    await old.unmount()
    await field.unmount()
  }
})

test('a click opens the search, noted as opened from the button', async () => {
  const calls: string[] = []
  const field = await render(ListSearchField, () => calls.push('search'))

  try {
    await act(() => field.button?.click())
    assert.equal(takeSearchSource(), 'button')
    assert.deepEqual(calls, ['search'])
  } finally {
    await field.unmount()
  }
})

// Enter and Space reach it as a click from the browser itself (happy-dom does not
// emulate that activation), so it has to stay a native button of type "button".
test('the field is a native button, so the keyboard opens it as a click', async () => {
  const field = await render(ListSearchField, () => undefined)

  try {
    assert.equal(field.button?.tagName, 'BUTTON')
    assert.equal(field.button?.getAttribute('type'), 'button')
  } finally {
    await field.unmount()
  }
})
