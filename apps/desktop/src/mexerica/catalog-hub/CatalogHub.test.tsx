import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { CatalogTab } from './tabs'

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

const page = (name: string) => () => createElement('input', { 'aria-label': name })
const Connectors = page('connectors')

mock.module('../plugins/PluginsPage', () => ({
  PluginsPage: ({ onSelectPage }: { onSelectPage: (page: string) => void }) =>
    createElement('input', { 'aria-label': 'plugins', onClick: () => onSelectPage('team.mail') }),
}))
mock.module('../device-apps/DeviceAppsPage', () => ({ DeviceAppsPage: page('device apps') }))
mock.module('../marketplace/MarketplacePage', () => ({ MarketplacePage: page('marketplace') }))

const { CatalogHub } = await import('./CatalogHub')
const { createRoot } = await import('react-dom/client')

async function render(first: CatalogTab, dir = 'ltr') {
  const container = dom.document.createElement('div')
  const selected: CatalogTab[] = []
  const pages: string[] = []

  container.style.direction = dir
  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  function Host() {
    const [active, setActive] = useState(first)

    return createElement(CatalogHub, {
      teamId: 't',
      userId: 'u',
      active,
      connectors: createElement(Connectors),
      onSelect: (tab: CatalogTab) => {
        selected.push(tab)
        setActive(tab)
      },
      onSelectPage: (key: string) => void pages.push(key),
      onOpenConversation: () => {},
      onManageSkills: () => {},
    })
  }
  await act(() => root.render(createElement(Host)))
  const tabs = () => [...container.querySelectorAll('[role="tab"]')]

  return {
    container,
    selected,
    pages,
    tabs,
    press: (key: string) =>
      act(() => {
        const event = new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })

        tabs()
          .find((tab) => tab.getAttribute('tabindex') === '0')
          ?.dispatchEvent(event)
      }),
    shown: () =>
      [...container.querySelectorAll('[role="tabpanel"]')]
        .filter((panel) => !panel.hasAttribute('hidden'))
        .map((panel) => panel.querySelector('input')?.getAttribute('aria-label')),
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('four tabs in order, and only the page asked for is loaded', async () => {
  const view = await render('team.plugins')

  assert.deepEqual(
    view.tabs().map((tab) => [tab.textContent, tab.getAttribute('aria-selected')]),
    [
      ['Connectors', 'false'],
      ['Plugins', 'true'],
      ['Device apps', 'false'],
      ['Marketplace', 'false'],
    ],
  )
  assert.deepEqual(view.shown(), ['plugins'])
  assert.equal(view.container.querySelectorAll('[role="tabpanel"]').length, 1)
  await view.close()
})

test('what was typed in a tab is still there after visiting another', async () => {
  const view = await render('team.integrations')
  const search = view.container.querySelector('input')

  assert.ok(search)
  search.value = 'gmail'
  await act(() => (view.tabs()[3] as unknown as HTMLElement).click())
  assert.deepEqual(view.shown(), ['marketplace'])
  await act(() => (view.tabs()[0] as unknown as HTMLElement).click())
  assert.deepEqual(view.shown(), ['connectors'])
  assert.equal(view.container.querySelector('input')?.value, 'gmail')
  await view.close()
})

test('a card in the Plugins tab can lead to a page outside the Catalog', async () => {
  const view = await render('team.plugins')

  await act(() => view.container.querySelector('input')!.click())
  assert.deepEqual(view.pages, ['team.mail'])
  assert.deepEqual(view.selected, [])
  await view.close()
})

test('pressing the tab already open does not navigate', async () => {
  const view = await render('team.integrations')

  await act(() => (view.tabs()[0] as unknown as HTMLElement).click())
  assert.deepEqual(view.selected, [])
  await view.close()
})

test('arrows, Home and End move between tabs and take the focus along', async () => {
  const view = await render('team.integrations')

  await view.press('ArrowLeft')
  assert.equal(dom.document.activeElement?.textContent, 'Marketplace')
  await view.press('ArrowRight')
  assert.equal(dom.document.activeElement?.textContent, 'Connectors')
  await view.press('End')
  await view.press('Home')
  await view.press('a')
  assert.deepEqual(view.selected, [
    'team.marketplace',
    'team.integrations',
    'team.marketplace',
    'team.integrations',
  ])
  await view.close()
})

test('in a right-to-left language the arrows follow what is on screen', async () => {
  const view = await render('team.integrations', 'rtl')

  await view.press('ArrowLeft')
  assert.deepEqual(view.selected, ['team.plugins'])
  await view.close()
})

test('local navigation collapses without unmounting the current tab and supports vertical arrows', async () => {
  const view = await render('team.integrations')
  const toggle = () => view.container.querySelector('button[aria-expanded]')!
  const page = view.container.querySelector('input')

  await act(() => toggle().click())
  assert.equal(toggle().getAttribute('aria-expanded'), 'false')
  assert.equal(view.container.querySelector('input'), page)
  await act(() => toggle().click())
  await view.press('ArrowDown')
  await view.press('ArrowUp')
  assert.deepEqual(view.selected, ['team.plugins', 'team.integrations'])
  await view.close()
})
