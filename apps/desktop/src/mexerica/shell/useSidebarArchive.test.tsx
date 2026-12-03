// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { WorkspaceController } from '../../app/workspace/useWorkspaceController'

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

const reload = () => undefined

mock.module('../../views/archived-chats/useArchivedChats', () => ({
  useArchivedChats: () => ({ items: [{ sessionId: 's1' }], failed: false, loading: false, reload }),
}))

const { useSidebarArchive } = await import('./useSidebarArchive')
const { createRoot } = await import('react-dom/client')

type Archive = ReturnType<typeof useSidebarArchive>

async function mount(shown: boolean) {
  let archive: Archive | undefined

  function Harness({ visible }: { visible: boolean }) {
    archive = useSidebarArchive('team', visible)

    return null
  }

  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(Harness, { visible: shown })))

  return {
    current: () => archive as Archive,
    rerender: (visible: boolean) => act(() => root.render(createElement(Harness, { visible }))),
    unmount: () => act(() => root.unmount()),
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

test('the archived list opens a moment after the menu item, and closes on leaving the pages', async () => {
  const view = await mount(true)

  try {
    await act(async () => {
      view.current().show()
      await tick()
    })
    assert.equal(view.current().open, true)
    // A scope replaces the pages: the list closes, and stays closed on the way back.
    await view.rerender(false)
    assert.equal(view.current().open, false)
    await view.rerender(true)
    assert.equal(view.current().open, false)
  } finally {
    await view.unmount()
  }
})

test('unmounting before the list opens cancels the pending open', async () => {
  const errors: unknown[] = []
  const original = console.error

  console.error = (...args: unknown[]) => errors.push(args)
  try {
    const view = await mount(true)

    view.current().show()
    await view.unmount()
    await tick()
  } finally {
    console.error = original
  }
  assert.deepEqual(errors, [])
})

test('the workspace keeps the archive open within a team and closes it for a different team', async () => {
  mock.module('../../components/Sidebar', () => ({
    Sidebar: ({ scope }: { scope: { teamId: string } }) => {
      const archive = useSidebarArchive(scope.teamId)

      return createElement('button', { onClick: archive.show }, String(archive.open))
    },
  }))
  mock.module('../../views/settings/useComputerAccessNotices', () => ({
    useComputerAccessNotices: mock(),
  }))
  const { WorkspaceSidebarPanel } = await import('../../app/workspace/WorkspaceSidebarPanel')
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const render = (teamId: string, sidebarActive: string) => {
    const ws = {
      scope: { kind: 'team', teamId },
      sidebarActive,
      workspaceActions: {},
    } as WorkspaceController

    return act(() =>
      root.render(
        createElement(WorkspaceSidebarPanel, {
          ws,
          user: { id: 'viewer', name: '', email: '', username: '' },
        }),
      ),
    )
  }

  try {
    await render('first', 'bots')
    await act(async () => {
      container.querySelector('button')?.click()
      await tick()
    })
    await render('first', 'tasks')
    assert.equal(container.textContent, 'true')
    await render('next', 'bots')
    assert.equal(container.textContent, 'false')
  } finally {
    await act(() => root.unmount())
  }
})
