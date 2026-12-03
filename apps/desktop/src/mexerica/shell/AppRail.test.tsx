// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { sidebarKeyTabUpdate } from '../../app/workspace/sidebarKeyTabUpdate'
import { createWorkspaceTab, pageLocationForTab } from '../../app/workspaceTabFactory'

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

mock.module('../../components/useReadyUpdate', () => ({ useReadyUpdate: () => update }))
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
    rerender: (next: AppRailProps) => act(() => root.render(createElement(AppRail, next))),
    button: (name: string) =>
      [...container.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === name,
      ),
    tabs: () =>
      [...container.querySelectorAll('[role="tab"]')].map((tab) => ({
        id: tab.id,
        name: tab.getAttribute('aria-label'),
      })),
    /** Opens the Settings menu and lists its items' text. */
    settingsItems: async () => {
      const gear = [...container.querySelectorAll('button')].find(
        (button) => button.getAttribute('aria-label') === 'Settings',
      )

      assert.ok(gear, 'a Settings button')
      await act(async () => {
        gear.click()
        await new Promise((resolve) => setTimeout(resolve, 30))
      })

      return [...dom.document.querySelectorAll('[role="menuitem"]')].map((item) =>
        (item.textContent ?? '').trim(),
      )
    },
    unmount: () => act(() => root.unmount()),
  }
}

const team = (calls: string[]): AppRailProps => ({
  tabs: { page: 0, onPage: (page) => calls.push(`page ${String(page)}`), counts: [2, 0, 0] },
  stats: { teamId: 't', active: 'team.agent', agentSessionId: null, onSelect: () => {} },
  connectors: { open: false, onOpen: () => calls.push('connectors') },
  onOpenMyPreferences: () => calls.push('preferences'),
  onOpenSettings: () => calls.push('settings'),
  onOpenComputers: () => calls.push('computers'),
  onOpenShortcutsHelp: () => calls.push('shortcuts'),
  user: { ...user },
  onLogout: () => {},
})

test('the rail has the three tabs, Stats, Connectors, Settings and the profile', async () => {
  const calls: string[] = []
  const view = await render(team(calls))

  try {
    assert.deepEqual(view.tabs(), [
      { id: 'sidebar-bots-tab', name: 'Bots · 2' },
      { id: 'sidebar-tasks-tab', name: 'Tasks' },
      { id: 'sidebar-inbox-tab', name: 'Inbox' },
    ])
    assert.equal(
      view.container.querySelector('[role="tablist"]')?.getAttribute('aria-orientation'),
      'vertical',
    )
    assert.ok(view.button('Stats'))
    const connectors = view.button('Connectors')

    assert.ok(connectors, 'a Connectors button')
    assert.equal(connectors.getAttribute('aria-pressed'), 'false')
    await act(() => connectors.click())
    await act(() => view.button('Tasks')?.click())
    assert.deepEqual(calls, ['connectors', 'page 1'])
    assert.ok(view.button('Example Person'), 'the profile menu')
    assert.equal(view.container.querySelector('button[aria-label$="team invitation"]'), null)
  } finally {
    await view.unmount()
  }
})

test('Settings holds the team pages and Help, and Archive only when offered', async () => {
  const calls: string[] = []
  const without = await render(team(calls))

  try {
    const items = await without.settingsItems()

    assert.deepEqual(
      items.map((item) => item.replace(/^(Team settings|Computers & runtimes).*/, '$1')),
      ['My preferences', 'Team settings', 'Computers & runtimes', 'Help'],
    )
  } finally {
    await without.unmount()
  }

  const withArchive = await render({ ...team(calls), onOpenArchive: () => calls.push('archive') })

  try {
    const items = await withArchive.settingsItems()

    assert.ok(items.includes('Archive'))
    const archive = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent?.trim() === 'Archive',
    ) as HTMLElement | undefined

    await act(() => archive?.click())
    assert.deepEqual(calls, ['archive'])
  } finally {
    await withArchive.unmount()
  }
})

test('a ready update marks the gear', async () => {
  update = { version: '9.9.9', percent: null, install: () => {} }
  const view = await render(team([]))

  try {
    const gear = view.button('Settings')
    const dot = view.container.querySelector(
      '[role="img"][aria-label="Update ready — version 9.9.9"]',
    )

    assert.ok(dot, 'the update dot sits on the gear')
    assert.equal(gear?.getAttribute('aria-describedby'), dot.id)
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
    assert.equal(view.button('Connectors'), undefined)
    assert.equal(view.button('Stats'), undefined)
    assert.ok(view.button('1 team invitation'))
    assert.ok(view.button('Example Person'))
    assert.equal(view.button('Settings'), undefined)
  } finally {
    await view.unmount()
  }
})

test('Stats opens and owns the selection until a page tab is shown again', async () => {
  const calls: string[] = []
  const props = team(calls)
  let tab = { ...createWorkspaceTab('t'), active: 'team.inbox' }
  const stats = {
    teamId: 't',
    active: tab.active,
    agentSessionId: null,
    onSelect: (key: string) => {
      calls.push(key)
      tab = sidebarKeyTabUpdate(key, tab, {
        grafanaInstancesByTeam: {},
        githubInstallationsByTeam: {},
        gitlabBindingsByTeam: {},
        gitlabNamespacesByTeam: {},
      })
    },
  }
  const tabs = {
    page: 2,
    onPage: (page: number) => calls.push(`page ${page}`),
    counts: [0, 0, 0],
  } as const
  const view = await render({ ...props, stats, tabs })
  const selected = () =>
    [
      ...view.container.querySelectorAll(
        '[role="tab"][aria-selected="true"], [data-rail-page][aria-pressed="true"]',
      ),
    ].map((button) => button.getAttribute('aria-label'))

  try {
    const button = view.button('Stats')

    assert.ok(button)
    assert.deepEqual(selected(), ['Inbox'])
    await act(() => button.click())
    assert.deepEqual(calls, ['team.home'])
    assert.equal(pageLocationForTab(tab).href, '/teams/t/home')
    await view.rerender({ ...props, stats: { ...stats, active: tab.active }, tabs })
    assert.deepEqual(selected(), ['Stats'])
    assert.equal(view.container.querySelectorAll('.sidebar-page-indicator.is-active').length, 0)
    assert.equal(view.button('Inbox')?.tabIndex, 0)

    await act(() => button.click())
    assert.deepEqual(calls, ['team.home', 'team.inbox'])
    assert.equal(pageLocationForTab(tab).href, '/teams/t/inbox')
    await view.rerender({ ...props, stats: { ...stats, active: tab.active }, tabs })
    assert.deepEqual(selected(), ['Inbox'])
    for (const [page, name] of ['Bots', 'Tasks', 'Inbox'].entries()) {
      await act(() => view.button(name)?.click())
      assert.equal(calls.at(-1), `page ${page}`)
    }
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
