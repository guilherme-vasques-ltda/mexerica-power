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
    onChangelogStatus: () => undefined,
    changelogGetState: () => Promise.resolve({ kind: 'unavailable' }),
    onUpdaterStatus: () => undefined,
    updaterGetState: () => Promise.resolve({ kind: 'idle' }),
  },
})

const { Sidebar } = await import('../../components/sidebar/Sidebar')
const { setSidebarMode } = await import('../../components/sidebar/sidebarModeStore')
const { createRoot } = await import('react-dom/client')

/** A page the rail opens: its own button, or Stats from the profile menu. */
async function checkPage(label: string, path: string, fromProfile = false) {
  const mount = dom.document.createElement('div')
  const root = createRoot(mount as unknown as HTMLElement)
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  dom.document.body.append(mount)
  setSidebarMode('t', 2)

  function Workspace() {
    const [tab, setTab] = useState(() => ({ ...createWorkspaceTab('t'), active: 'team.inbox' }))

    return (
      <>
        <Sidebar
          scope={tab.scope}
          active={tab.active}
          user={fromProfile ? ({ id: 'u', name: 'Example Person' } as never) : null}
          onLogout={() => undefined}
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
        createElement(QueryClientProvider, { client: queries }, createElement(Workspace)),
      ),
    )
    const rail = mount.querySelector('[data-app-rail]')
    const railButton = rail?.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)
    const pageButton = fromProfile
      ? rail?.querySelector<HTMLButtonElement>('[aria-label="Example Person"]')
      : railButton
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
    if (fromProfile) {
      assert.equal(railButton, null, `${label} has no rail button`)
      const item = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
        (node) => node.textContent?.trim() === label,
      ) as HTMLElement | undefined

      assert.ok(item, `${label} is in the profile menu`)
      await act(() => item.click())
    }
    assert.equal(main.getAttribute('data-route'), `/teams/t/${path}`)
    if (!fromProfile) assert.equal(pageButton.getAttribute('aria-pressed'), 'true')
    assert.equal(inbox.getAttribute('aria-pressed'), 'false')
    assert.equal(footer(), null)
    assert.equal(spacer.style.width, '0px')
    assert.equal(panel.hasAttribute('inert'), true)
    assert.match(panel.style.transform, /translateX\(calc\(-100%/)

    await act(() => inbox.click())
    assert.equal(main.getAttribute('data-route'), '/teams/t/inbox')
    if (!fromProfile) assert.equal(pageButton.getAttribute('aria-pressed'), 'false')
    assert.equal(inbox.getAttribute('aria-pressed'), 'true')
    assert.equal(footer()?.getAttribute('aria-selected'), 'true')
    assert.equal(spacer.style.width, width)
    assert.equal(panel.hasAttribute('inert'), false)
    assert.equal(panel.style.transform, 'translateX(0)')
  } finally {
    await act(() => root.unmount())
    queries.clear()
    mount.remove()
  }
}

test('Stats, from the profile menu, frees the Inbox panel space and Inbox takes it back', () =>
  checkPage('Stats', 'home', true))

test('Calendar frees the Inbox panel space and Inbox takes it back on return', () =>
  checkPage('Automation calendar', 'schedule'))
