// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

mock.module('../../components/ui/menu', () => ({
  MenuItem: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) =>
    createElement(
      'button',
      {
        type: 'button',
        onClick: () => {
          onClick?.()
        },
      },
      children,
    ),
}))
mock.module('../../hooks/useThisComputer.ts', () => ({ useThisComputer: () => null }))
mock.module('../../mexerica/project-workspaces/useProjectWorkspaces.ts', () => ({
  useWorkspacePolling: () => {},
  useProjectWorkspaces: () => [
    {
      id: '765985bd-f2fa-4a47-be79-21bedad5de01',
      sessionId: 'session-1',
      runtimeId: 'runtime-1',
      projectId: 'project-1',
      projectKey: 'key',
      repositoryId: 'repo',
      sourceRoot: '/source',
      relativeProjectPath: '',
      worktreeRoot: '/worktrees/task',
      workspacePath: '/worktrees/task',
      branch: 'mep/task',
      baseBranch: 'main',
      baseCommit: 'abc',
      createdAt: 0,
      state: 'ready',
    },
  ],
}))

const dom = new Window()
const values = {
  window: Object.assign(dom, {
    api: { mobileSimulator: () => Promise.resolve({ ok: true, value: null }) },
  }),
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  MouseEvent: dom.MouseEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}
const original = Object.keys(values).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)

for (const [key, value] of Object.entries(values))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { useConversationProject } = await import('./useConversationProject.tsx')
const { setMobileSimulatorEnabled } = await import('../../mexerica/mobile-simulator/preference.ts')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setMobileSimulatorEnabled(true)
})

test('the conversation menu offers Mobile simulator and hides it when the preference is off', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const opened: unknown[] = []
  const ws = {
    selectedSessionId: 'session-1',
    selectedSessionReadOnly: false,
    workspaceActions: {
      openTab: (tab: unknown) => {
        opened.push(tab)
      },
    },
    setAgentSidebarPendingFork: () => {},
  }
  const Menu = () => {
    const { menu } = useConversationProject({
      ws: ws as never,
      teamId: 'team-1',
      paneInFront: true,
    })

    return createElement('div', null, menu)
  }

  try {
    await act(async () => {
      root.render(createElement(Menu))
      await Promise.resolve()
    })
    const button = [...dom.document.querySelectorAll('button')].find(
      (item) => item.textContent === 'Mobile simulator',
    )

    assert.ok(button, 'Mobile simulator entry is shown')
    await act(async () => {
      button.click()
      await Promise.resolve()
    })
    assert.equal(opened.length, 1)
    assert.equal((opened[0] as { active: string }).active, 'team.mobile-simulator')
    assert.equal(
      (opened[0] as { mobileSimulatorSessionId?: string }).mobileSimulatorSessionId,
      'session-1',
    )

    await act(async () => {
      setMobileSimulatorEnabled(false)
      root.render(createElement(Menu))
      await Promise.resolve()
    })
    assert.ok(
      ![...dom.document.querySelectorAll('button')].some(
        (item) => item.textContent === 'Mobile simulator',
      ),
    )
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
