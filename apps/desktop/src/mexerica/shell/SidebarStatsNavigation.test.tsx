import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import { sidebarKeyTabUpdate } from '../../app/workspace/sidebarKeyTabUpdate'
import { pageLocationForTab, createWorkspaceTab } from '../../app/workspaceTabFactory'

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

Object.defineProperty(dom, 'api', {
  value: {
    appSetDockBadge: () => Promise.resolve(),
    authListAccounts: () => Promise.resolve([]),
    agentListConversations: () => Promise.resolve({ conversations: [], nextCursor: null }),
    onUpdaterStatus: () => undefined,
    onAgentChanges: () => () => {},
    agentFollowChanges: async () => undefined,
    updaterGetState: () => Promise.resolve({ kind: 'idle' }),
  },
})

const { Sidebar } = await import('../../components/sidebar/Sidebar')
const { setSidebarMode } = await import('../../components/sidebar/sidebarModeStore')
const { ThemeContext } = await import('../../hooks/useTheme')
const { createRoot } = await import('react-dom/client')

async function withSidebar(check: (mount: HTMLElement) => Promise<void>, fromProfile = false) {
  const mount = dom.document.createElement('div')
  const root = createRoot(mount as unknown as HTMLElement)
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  dom.document.body.append(mount)
  setSidebarMode('t', 2)

  function Workspace() {
    const [tab, setTab] = useState(() => ({ ...createWorkspaceTab('t'), active: 'team.inbox' }))
    const [collapsed, setCollapsed] = useState(false)

    return (
      <>
        <Sidebar
          scope={tab.scope}
          active={tab.active}
          user={fromProfile ? ({ id: 'u', name: 'Example Person' } as never) : null}
          onLogout={() => undefined}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((previous) => !previous)}
          onSelect={(key) =>
            setTab((current) =>
              sidebarKeyTabUpdate(key, current, {
                grafanaInstancesByTeam: {},
                githubInstallationsByTeam: {},
                gitlabBindingsByTeam: {},
                gitlabNamespacesByTeam: {},
              }),
            )
          }
        />
        <main data-route={pageLocationForTab(tab).href} />
      </>
    )
  }

  try {
    await act(() =>
      root.render(
        createElement(
          ThemeContext.Provider,
          { value: { preference: 'system', resolved: 'light', setPreference: () => undefined } },
          createElement(QueryClientProvider, { client: queries }, createElement(Workspace)),
        ),
      ),
    )
    await check(mount as unknown as HTMLElement)
  } finally {
    await act(() => root.unmount())
    queries.clear()
    mount.remove()
  }
}

test('Stats, from the profile menu, frees the Inbox panel space and Inbox takes it back', () =>
  withSidebar(async (mount) => {
    const rail = mount.querySelector('[data-app-rail]')
    const pageButton = rail?.querySelector<HTMLButtonElement>('[aria-label="Example Person"]')
    const inbox = rail?.querySelector<HTMLButtonElement>('[aria-label="Inbox"]')
    const footer = () => mount.querySelector('[data-team-footer] #sidebar-inbox-tab')
    const spacer = rail?.nextElementSibling as HTMLElement | undefined
    const panel = mount.querySelector('aside')
    const main = mount.querySelector('main')

    assert.ok(pageButton && inbox && spacer && panel && main)
    assert.equal(rail?.querySelector('[data-tour-target="inbox"]'), inbox)
    const width = spacer.style.width

    assert.ok(Number.parseFloat(width) > 0)
    assert.equal(panel.hasAttribute('inert'), false)
    assert.equal(inbox.getAttribute('aria-pressed'), 'true')
    assert.equal(footer()?.getAttribute('aria-selected'), 'true')

    await act(() => pageButton.click())
    assert.equal(rail?.querySelector('[aria-label="Stats"]'), null, 'Stats has no rail button')
    const row = (name: string) =>
      [...dom.document.querySelectorAll('[role="menuitem"]')].find(
        (node) => node.textContent?.trim() === name,
      ) as HTMLElement | undefined

    await act(async () => {
      row('Usage')?.click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    const item = row('Stats')

    assert.ok(item, 'Stats is in the profile menu')
    await act(() => item.click())
    assert.equal(main.getAttribute('data-route'), '/teams/t/home')
    assert.equal(inbox.getAttribute('aria-pressed'), 'false')
    assert.equal(footer(), null)
    assert.equal(spacer.style.width, '0px')
    assert.equal(panel.hasAttribute('inert'), true)
    assert.match(panel.style.transform, /translateX\(calc\(-100%/)

    await act(() => inbox.click())
    assert.equal(main.getAttribute('data-route'), '/teams/t/inbox')
    assert.equal(inbox.getAttribute('aria-pressed'), 'true')
    assert.equal(footer()?.getAttribute('aria-selected'), 'true')
    assert.equal(spacer.style.width, width)
    assert.equal(panel.hasAttribute('inert'), false)
    assert.equal(panel.style.transform, 'translateX(0)')
  }, true))

test('Calendar keeps the same sidebar and selects Automations until returning to Inbox', () =>
  withSidebar(async (mount) => {
    const sidebar = mount.querySelector('aside')
    const footer = sidebar?.querySelector('[data-team-footer]')
    const calendar = footer?.querySelector<HTMLButtonElement>('[aria-label="Automations"]')
    const inbox = footer?.querySelector<HTMLButtonElement>('#sidebar-inbox-tab')
    const spacer = mount.querySelector<HTMLElement>('[data-app-rail] + .sidebar-surface')
    const main = mount.querySelector('main')

    assert.ok(sidebar && footer && calendar && inbox && spacer && main)
    const width = spacer.style.width

    assert.ok(Number.parseFloat(width) > 0)
    assert.equal(inbox.getAttribute('aria-selected'), 'true')
    await act(() => calendar.click())

    assert.equal(main.getAttribute('data-route'), '/teams/t/schedule')
    assert.equal(spacer.style.width, width)
    assert.equal(sidebar.hasAttribute('inert'), false)
    assert.equal(sidebar.style.transform, 'translateX(0)')
    assert.equal(sidebar.querySelector('[data-team-footer]'), footer)
    assert.equal(calendar.getAttribute('aria-pressed'), 'true')
    assert.equal(footer.querySelector('[aria-selected="true"]'), null)

    await act(() => inbox.click())
    assert.equal(main.getAttribute('data-route'), '/teams/t/inbox')
    assert.equal(calendar.getAttribute('aria-pressed'), 'false')
    assert.equal(inbox.getAttribute('aria-selected'), 'true')
    assert.equal(spacer.style.width, width)
  }))

test('Calendar stays in the rail while the sidebar is collapsed', () =>
  withSidebar(async (mount) => {
    const toggle = () => mount.querySelector<HTMLButtonElement>('[aria-label$="sidebar"]')
    const rail = mount.querySelector('[data-app-rail]')
    const calendar = rail?.querySelector<HTMLButtonElement>('[aria-label="Automation calendar"]')
    const spacer = mount.querySelector<HTMLElement>('[data-app-rail] + .sidebar-surface')
    const main = mount.querySelector('main')

    assert.ok(calendar && spacer && main && toggle())
    await act(() => toggle()?.click())
    await act(() => calendar.click())
    assert.equal(main.getAttribute('data-route'), '/teams/t/schedule')
    assert.equal(calendar.getAttribute('aria-pressed'), 'true')
    assert.equal(mount.querySelector('[data-team-footer]'), null)
    assert.equal(spacer.style.width, '0px')

    assert.ok(toggle(), 'the calendar does not hide the sidebar toggle')
    await act(() => toggle()?.click())
    assert.ok(Number.parseFloat(spacer.style.width) > 0)
    assert.equal(
      mount
        .querySelector('[data-team-footer] [aria-label="Automations"]')
        ?.getAttribute('aria-pressed'),
      'true',
    )
  }))
