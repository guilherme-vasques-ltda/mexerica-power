import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect, useState } from 'react'

import type { UserInfo } from '../../types'
import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy(
    { apiUrlSync: () => 'https://api.example.com' },
    { get: (own, name) => Reflect.get(own, name) ?? (() => Promise.resolve(null)) },
  ),
})
// The bar over the panes asks the computer for its state, which this test has none of.
const topBar = await import('../../mexerica/shell/TopBar')

mock.module('../../mexerica/shell/TopBar', () => ({
  ...topBar,
  WindowWithTopBar: ({ children }: { children: ReactNode }) => children,
}))

const { createRoot } = await import('react-dom/client')
const { WorkspaceSplits } = await import('./WorkspaceSplits')
const { useWorkspacePane } = await import('./WorkspacePaneContext')
const { createWorkspaceState, teamScopeOf } = await import('./store/workspaceState')
const { createWorkspaceStore } = await import('./store/workspaceStore')
const { isMac } = await import('../../lib/platform')

// A pane with a workspace of its own and nothing drawn in it.
function Pane() {
  const pane = useWorkspacePane()
  const register = pane?.registerStore
  const [store] = useState(() =>
    createWorkspaceStore({
      ...createWorkspaceState(),
      ...pane?.initialState,
      teamsKnown: true,
      teamScope: teamScopeOf('team-1'),
    }),
  )

  useEffect(() => register?.(store), [register, store])

  return null
}

test('the split shortcut opens a second pane, and its divider resizes both', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  await act(async () =>
    root.render(
      <WorkspaceSplits
        user={{ id: 'u1', name: 'Mei', email: 'mei@example.com' } as UserInfo}
        onUserUpdated={() => {}}
        onLogout={() => Promise.resolve()}
        Pane={Pane}
      />,
    ),
  )
  const panes = () => [...host.querySelectorAll<HTMLElement>('[data-workspace-split-pane]')]
  const widths = () => panes().map((pane) => Math.round(Number.parseFloat(pane.style.width)))

  assert.equal(panes().length, 1)
  assert.equal(host.querySelector('[role="separator"]'), null)
  await act(async () => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'd',
        code: 'KeyD',
        metaKey: isMac,
        ctrlKey: !isMac,
        bubbles: true,
        cancelable: true,
      }),
    )
  })
  assert.deepEqual(widths(), [50, 50])
  assert.equal(host.querySelectorAll('[data-pane-active="true"]').length, 1)
  await act(async () => {
    host
      .querySelector('[role="separator"]')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  assert.deepEqual(widths(), [55, 45])
  await act(async () => root.unmount())
})
