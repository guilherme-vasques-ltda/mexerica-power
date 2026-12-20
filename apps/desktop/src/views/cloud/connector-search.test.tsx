// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ExtraSuggestion } from './connector-search'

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

const { ConnectorSearch } = await import('./connector-search')
const { createRoot } = await import('react-dom/client')

function setup() {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const picked: string[] = []
  const filters: string[] = []

  dom.document.body.append(container)

  const render = (
    filter: string,
    options: { extra?: ExtraSuggestion[]; searching?: boolean } = {},
  ) =>
    act(() =>
      root.render(
        createElement(ConnectorSearch, {
          catalog: [],
          installed: new Set<string>(),
          filter,
          personal: [],
          onFilterChange: (value) => filters.push(value),
          onPick: (item) => picked.push(item.key),
          onPickPersonal: (provider) => picked.push(provider),
          ...options,
        }),
      ),
    )
  const input = () => {
    const element = container.querySelector('input')

    assert.ok(element)

    return element
  }
  const active = () =>
    dom.document.getElementById(input().getAttribute('aria-activedescendant') ?? '')?.textContent
  const focus = () => act(() => input().focus())
  const press = (key: string) =>
    act(() => {
      input().dispatchEvent(
        new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      )
    })
  const offer = (key: string, name: string): ExtraSuggestion => ({
    key,
    name,
    logo: null,
    subtitle: 'Mexerica Plugins',
    status: null,
    pick: () => picked.push(key),
  })
  const unmount = async () => {
    await act(() => root.unmount())
    container.remove()
  }

  return { render, focus, press, input, active, picked, filters, offer, unmount }
}

test('the arriving option is highlighted and Enter activates it without moving focus', async () => {
  const view = setup()

  try {
    await view.render('')
    await view.focus()
    await view.render('1999', { searching: true })
    assert.equal(view.input().getAttribute('aria-activedescendant'), null)
    await view.render('1999', { extra: [view.offer('service-1999', 'Demo 1999')] })

    assert.match(view.active() ?? '', /Demo 1999/)
    await view.press('Enter')
    assert.deepEqual(view.picked, ['service-1999'])
    assert.deepEqual(view.filters, [])
    assert.equal(dom.document.activeElement, view.input())
    assert.equal(view.input().value, '1999')
  } finally {
    await view.unmount()
  }
})

test('new suggestions do not move a keyboard highlight or select a same-name alternative', async () => {
  const view = setup()

  try {
    await view.render('')
    await view.focus()
    const local = [view.offer('first', 'First'), view.offer('manual', 'Same name')]

    await view.render('name', { extra: local, searching: true })
    await view.press('ArrowDown')
    if (!view.active()?.includes('Same name')) await view.press('ArrowDown')
    assert.match(view.active() ?? '', /Same name/)
    const activeId = view.input().getAttribute('aria-activedescendant')

    await view.render('name', { extra: [...local, view.offer('late', 'Same name')] })
    assert.equal(view.input().getAttribute('aria-activedescendant'), activeId)
    await view.press('Enter')
    assert.deepEqual(view.picked, ['manual'])
  } finally {
    await view.unmount()
  }
})

test('Enter without an option does not activate a result delivered after the popup closes', async () => {
  const view = setup()

  try {
    await view.render('')
    await view.focus()
    await view.render('1999', { searching: true })
    await view.press('Enter')
    await view.render('1999', { extra: [view.offer('service-1999', 'Demo 1999')] })

    assert.equal(view.input().getAttribute('aria-expanded'), 'false')
    assert.equal(view.input().getAttribute('aria-activedescendant'), null)
    assert.deepEqual(view.picked, [])
    assert.equal(dom.document.activeElement, view.input())
  } finally {
    await view.unmount()
  }
})
