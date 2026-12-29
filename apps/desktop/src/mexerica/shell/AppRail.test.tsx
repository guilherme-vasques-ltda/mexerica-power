// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AppRailProps } from './AppRail'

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

let update: { version: string; percent: null; install: () => void } | null = null

mock.module('../../components/useReadyUpdate', () => ({
  useReadyUpdate: () => update,
  useUpdaterState: () => ({ kind: 'idle' }),
}))
mock.module('../../components/useChangelog', () => ({
  useChangelog: () => ({
    entries: [],
    unread: false,
    markSeen: () => {},
    readerEntry: null,
    openEntry: () => {},
    closeReader: () => {},
  }),
}))

const { AppRail } = await import('./AppRail')
const { createRoot } = await import('react-dom/client')

const user = { id: 'u1', name: 'Example Person', email: 'person@example.com' } as const

async function render(props: AppRailProps) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(AppRail, props)))

  return {
    container,
    button: (name: string) =>
      [...container.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === name,
      ),
    tabs: () =>
      [...container.querySelectorAll('[role="tab"]')].map((tab) => ({
        id: tab.id,
        name: tab.getAttribute('aria-label'),
      })),
    unmount: () => act(() => root.unmount()),
  }
}

const team = (calls: string[]): AppRailProps => ({
  tabs: { page: 0, onPage: (page) => calls.push(`page ${String(page)}`), counts: [2, 0, 0] },
  stats: { teamId: 't', active: 'team.agent', agentSessionId: null, onSelect: () => {} },
  catalog: { active: false, onOpen: () => calls.push('catalog') },
  onOpenUserSettings: () => calls.push('settings'),
  user: { ...user },
  onLogout: () => {},
})

test('the rail has the three tabs, Catalog and the profile', async () => {
  const calls: string[] = []
  const view = await render(team(calls))

  try {
    assert.deepEqual(view.tabs(), [
      { id: 'sidebar-bots-tab', name: 'Conversations · 2' },
      { id: 'sidebar-tasks-tab', name: 'Jobs' },
      { id: 'sidebar-inbox-tab', name: 'Inbox' },
    ])
    assert.equal(
      view.container.querySelector('[role="tablist"]')?.getAttribute('aria-orientation'),
      'vertical',
    )
    assert.equal(view.button('Stats'), undefined, 'Stats moved to the profile menu')
    assert.equal(view.button('Drive'), undefined)
    assert.equal(view.button('My tasks'), undefined)
    const catalog = view.button('Catalog')

    assert.ok(catalog, 'a Catalog button')
    assert.equal(catalog.getAttribute('aria-pressed'), 'false')
    await act(() => catalog.click())
    await act(() => view.button('Jobs')?.click())
    assert.deepEqual(calls, ['catalog', 'page 1'])
    assert.ok(view.button('Example Person'), 'the profile menu')
    assert.equal(view.container.querySelector('button[aria-label$="team invitation"]'), null)
  } finally {
    await view.unmount()
  }
})

test('the personal tasks entry sits after Agenda and before Drive without adding a tab', async () => {
  const calls: string[] = []
  const view = await render({
    ...team(calls),
    calendar: { active: false, onOpen: () => {} },
    personalTasks: { active: true, onOpen: () => calls.push('my tasks') },
    drive: { active: false, onOpen: () => {} },
  })

  try {
    const button = view.button('My tasks')

    assert.equal(button?.getAttribute('aria-pressed'), 'true')
    const railPages = [...view.container.querySelectorAll('button[aria-label]')]
      .map((element) => element.getAttribute('aria-label'))
      .filter(
        (label) => label === 'Automation calendar' || label === 'My tasks' || label === 'Drive',
      )
    const at = railPages.indexOf('My tasks')

    assert.deepEqual(railPages.slice(at - 1, at + 2), ['Automation calendar', 'My tasks', 'Drive'])
    assert.equal(view.tabs().length, 3)
    await act(() => button?.click())
    assert.deepEqual(calls, ['my tasks'])
  } finally {
    await view.unmount()
  }
})

test('personal and shared tasks share one rail entry that keeps the page that is open', async () => {
  const calls: string[] = []
  const both = await render({
    ...team(calls),
    personalTasks: { active: false, onOpen: () => calls.push('my tasks') },
    sharedTasks: { active: true, onOpen: () => calls.push('shared tasks') },
  })

  try {
    assert.equal(both.button('Shared tasks'), undefined)
    const entry = both.button('My tasks')

    assert.equal(entry?.getAttribute('aria-pressed'), 'true')
    await act(() => entry?.click())
    assert.deepEqual(calls, ['shared tasks'])
  } finally {
    await both.unmount()
  }

  const sharedOnly = await render({
    ...team(calls),
    sharedTasks: { active: false, onOpen: () => calls.push('shared only') },
  })

  try {
    assert.equal(sharedOnly.button('My tasks'), undefined)
    assert.equal(sharedOnly.button('Shared tasks')?.getAttribute('aria-pressed'), 'false')
  } finally {
    await sharedOnly.unmount()
  }
})

test('People and Notes appear only when each is offered, and open their own page', async () => {
  const calls: string[] = []
  const none = await render(team(calls))

  try {
    assert.equal(none.button('People'), undefined)
    assert.equal(none.button('Notes'), undefined)
  } finally {
    await none.unmount()
  }
  const view = await render({
    ...team(calls),
    people: { active: true, onOpen: () => calls.push('people') },
    notes: { active: false, onOpen: () => calls.push('notes') },
  })

  try {
    assert.equal(view.button('People')?.getAttribute('aria-pressed'), 'true')
    assert.equal(view.button('Notes')?.getAttribute('aria-pressed'), 'false')
    await act(() => view.button('Notes')?.click())
    assert.deepEqual(calls, ['notes'])
  } finally {
    await view.unmount()
  }
  const notesOnly = await render({ ...team([]), notes: { active: false, onOpen: () => {} } })

  try {
    assert.equal(notesOnly.button('People'), undefined)
    assert.ok(notesOnly.button('Notes'))
  } finally {
    await notesOnly.unmount()
  }
})

test('the profile menu opens Stats, between the accounts and Settings', async () => {
  const opened: string[] = []
  const view = await render({
    ...team([]),
    stats: {
      teamId: 't',
      active: 'team.agent',
      agentSessionId: null,
      onSelect: (key) => opened.push(key),
    },
  })
  const api = { authListAccounts: () => Promise.resolve([]) }

  Object.defineProperty(dom, 'api', { configurable: true, value: api })
  try {
    await act(() => view.button('Example Person')?.click())
    const items = [...dom.document.querySelectorAll('[role="menuitem"]')]
    const names = items.map((item) => item.textContent?.trim())
    const stats = items.find((item) => item.textContent?.trim() === 'Stats') as
      HTMLElement | undefined

    assert.ok(stats, 'a Stats item')
    const at = (name: string) => names.findIndex((text) => text?.startsWith(name))

    assert.ok(at('Add account') >= 0 && at('Add account') < at('Stats'), names.join(' | '))
    assert.ok(at('Stats') < at('Settings'), names.join(' | '))
    await act(() => stats.click())
    assert.deepEqual(opened, ['team.home'])
  } finally {
    await view.unmount()
  }
})

test('Bot resource use is in the profile menu above Stats, not on the rail', async () => {
  const calls: string[] = []
  const view = await render({
    ...team(calls),
    resourceMonitor: { active: false, onOpen: () => calls.push('resources') },
  })

  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: { authListAccounts: () => Promise.resolve([]) },
  })
  try {
    assert.equal(view.button('Agent resource use'), undefined)
    await act(() => view.button('Example Person')?.click())
    const items = [...dom.document.querySelectorAll('[role="menuitem"]')]
    const names = items.map((item) => item.textContent?.trim())
    const at = names.indexOf('Agent resource use')

    assert.ok(at >= 0, names.join(' | '))
    assert.equal(names[at + 1], 'Stats')
    await act(() => (items[at] as unknown as HTMLElement).click())
    assert.deepEqual(calls, ['resources'])
  } finally {
    await view.unmount()
  }
})

test('Settings has no button of its own: the profile menu opens it once', async () => {
  const calls: string[] = []
  const view = await render(team(calls))

  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: { authListAccounts: () => Promise.resolve([]) },
  })
  try {
    assert.equal(view.button('Settings'), undefined)
    await act(() => view.button('Example Person')?.click())
    const settings = [...dom.document.querySelectorAll('[role="menuitem"]')].filter((item) =>
      item.textContent?.trim().startsWith('Settings'),
    )

    assert.equal(settings.length, 1)
    await act(() => (settings[0] as unknown as HTMLElement).click())
    assert.deepEqual(calls, ['settings'])
  } finally {
    await view.unmount()
  }
})

test('a ready update marks the profile, where Settings opens', async () => {
  update = { version: '9.9.9', percent: null, install: () => {} }
  const view = await render(team([]))

  try {
    assert.ok(
      view.container.querySelector(
        '[data-tour-target="settings"] [role="img"][aria-label="Update ready — version 9.9.9"]',
      ),
      'the update dot sits on the profile',
    )
  } finally {
    update = null
    await view.unmount()
  }
})

test('without a team the rail keeps invitations and the profile but no empty menu', async () => {
  const view = await render({
    user: { ...user },
    onLogout: () => {},
    pendingInvitations: [{ id: 'i1', inviteeEmail: 'person@example.com' } as never],
  })

  try {
    assert.equal(view.tabs().length, 0)
    assert.equal(view.button('Catalog'), undefined)
    assert.equal(view.button('Stats'), undefined)
    assert.ok(view.button('1 team invitation'))
    assert.ok(view.button('Example Person'))
    assert.equal(view.button('Settings'), undefined)
  } finally {
    await view.unmount()
  }
})

test('with a scope shown instead of the pages, no tab is selected nor points at a page', async () => {
  const calls: string[] = []
  const props = team(calls)
  const selected = (view: Awaited<ReturnType<typeof render>>) =>
    [...view.container.querySelectorAll('[role="tab"]')].map((tab) => [
      tab.getAttribute('aria-selected'),
      tab.getAttribute('aria-controls'),
      tab.getAttribute('tabindex'),
    ])
  const pages = await render(props)

  try {
    assert.deepEqual(selected(pages)[0], ['true', 'sidebar-bots-page', '0'])
  } finally {
    await pages.unmount()
  }

  const scope = await render({ ...props, tabs: props.tabs && { ...props.tabs, panels: false } })

  try {
    // The last page keeps the tab stop, so the rail stays reachable by keyboard.
    assert.deepEqual(selected(scope), [
      ['false', null, '0'],
      ['false', null, '-1'],
      ['false', null, '-1'],
    ])
  } finally {
    await scope.unmount()
  }
})

test('Drive opens from the rail and its full-width page deselects the list tabs', async () => {
  const calls: string[] = []
  const view = await render({
    ...team(calls),
    drive: { active: true, onOpen: () => calls.push('drive') },
  })

  try {
    const drive = view.button('Drive')

    assert.ok(drive)
    assert.equal(drive.getAttribute('aria-pressed'), 'true')
    assert.equal(view.container.querySelector('[role="tab"][aria-selected="true"]'), null)
    await act(() => drive.click())
    assert.deepEqual(calls, ['drive'])
  } finally {
    await view.unmount()
  }
})

test('Connectors, Plugins and Marketplace share one entry, which deselects the list tabs', async () => {
  const calls: string[] = []
  const view = await render({
    ...team(calls),
    catalog: { active: true, onOpen: () => calls.push('catalog') },
  })

  try {
    const catalog = view.button('Catalog')

    assert.ok(catalog)
    assert.equal(catalog.getAttribute('aria-pressed'), 'true')
    assert.equal(view.button('Connectors'), undefined)
    assert.equal(view.button('Plugins'), undefined)
    assert.equal(view.container.querySelector('[role="tab"][aria-selected="true"]'), null)
    await act(() => catalog.click())
    assert.deepEqual(calls, ['catalog'])
  } finally {
    await view.unmount()
  }
})
