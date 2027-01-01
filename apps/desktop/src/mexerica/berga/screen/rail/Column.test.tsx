import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AppRailProps } from '../../../shell/AppRail'

const dom = new Window({ url: 'http://localhost' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
Object.defineProperty(dom, 'api', {
  configurable: true,
  value: { authListAccounts: () => Promise.resolve([]) },
})

let skybergaOn = false

mock.module('../../../../components/useReadyUpdate', () => ({
  useReadyUpdate: () => null,
  useUpdaterState: () => ({ kind: 'idle' }),
}))
mock.module('../../../skyberga/preload-adapter.ts', () => ({
  resolveSkybergaPreloadApi: () => ({
    settings: {
      load: async () => ({ enabled: skybergaOn }),
      update: async () => {
        skybergaOn = true
      },
    },
    session: { getSnapshot: async () => null, onSnapshot: () => () => {} },
  }),
}))
Object.defineProperty(dom, 'mexericaSkyberga', { configurable: true, value: {} })

const { AppRail } = await import('../../../shell/AppRail')
const { ThemeContext } = await import('../../../../hooks/useTheme')
const { createRoot } = await import('react-dom/client')

const calls: string[] = []
const page = (name: string) => ({ active: false, onOpen: () => calls.push(name) })
const props = (docked: boolean): AppRailProps => ({
  column: { named: docked, docked, withNotice: (draw) => draw('notice') },
  teamNavigation: docked ? 'footer' : 'rail',
  tabs: { page: 0, onPage: (id) => calls.push(`page ${String(id)}`), counts: [0, 0, 3] },
  onSearch: () => calls.push('search'),
  calendar: page('automations'),
  personalTasks: page('to-dos'),
  drive: page('drive'),
  catalog: page('catalog'),
  user: { id: 'u1', name: 'Example Person', email: 'person@example.com' },
  onLogout: () => {},
})

async function render(value: AppRailProps) {
  const container = dom.document.createElement('div')

  dom.document.body.replaceChildren(container)
  const root = createRoot(container as unknown as HTMLElement)
  const theme = { preference: 'system', resolved: 'light', setPreference: () => {} } as const

  await act(async () =>
    root.render(
      createElement(ThemeContext.Provider, { value: theme }, createElement(AppRail, value)),
    ),
  )
  const named = (name: string) =>
    [...container.querySelectorAll('button')].filter((button) =>
      button.getAttribute('aria-label')?.startsWith(name),
    )

  return { container, named, unmount: () => act(async () => root.unmount()) }
}

test('every entry has its name, once, in one list of tabs', async () => {
  const view = await render(props(true))

  try {
    assert.match(
      view.container.textContent ?? '',
      /Conversations.*Jobs.*Inbox.*Automations.*To-dos.*Drive.*Catalog/u,
    )
    assert.equal(view.container.querySelectorAll('[role="tab"]').length, 3)
    assert.equal(view.named('Inbox').length, 1, 'the Inbox is only a tab')
    assert.equal(view.named('Automation').length, 1)
    assert.equal(view.named('People').length, 0, 'an area the person hid stays out')
    assert.equal(view.named('Search').length, 0, 'the list beside it has the field')
    assert.equal(view.container.querySelector('[data-rail-notice]')?.textContent, 'notice')
    await act(async () => view.named('Jobs')[0].click())
    await act(async () => view.named('Automation')[0].click())
    assert.deepEqual(calls.splice(0), ['page 1', 'automations'])
  } finally {
    await view.unmount()
  }
})

test('without the list beside it, Search is back and the icons stand alone', async () => {
  const view = await render(props(false))

  try {
    assert.equal(view.container.querySelector('[data-rail-name]'), null)
    await act(async () => view.named('Search')[0].click())
    assert.deepEqual(calls.splice(0), ['search'])
  } finally {
    await view.unmount()
  }
})

test('Skyberga opens from the photo, with its state in words', async () => {
  const view = await render(props(true))

  try {
    assert.equal(view.container.querySelector('[data-skyberga-entry]'), null)
    await act(async () => view.named('Example Person')[0].click())
    const entry = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent === 'Skyberga: off',
    )

    assert.ok(entry)
    await act(async () => (entry as unknown as HTMLElement).click())
    assert.equal(skybergaOn, true)
  } finally {
    await view.unmount()
  }
})
