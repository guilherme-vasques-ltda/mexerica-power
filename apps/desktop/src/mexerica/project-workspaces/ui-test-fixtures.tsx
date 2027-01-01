// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { WorktreeRecord, WorktreeStatus } from './contract.ts'
import type { ReactNode } from 'react'

export const record: WorktreeRecord = {
  id: '765985bd-f2fa-4a47-be79-21bedad5de01',
  sessionId: 'session',
  runtimeId: 'runtime',
  projectId: 'project',
  projectKey: 'key',
  repositoryId: 'repo',
  sourceRoot: '/source',
  relativeProjectPath: 'apps/site',
  worktreeRoot: '/worktrees/task',
  workspacePath: '/worktrees/task/apps/site',
  branch: 'mep/task-a13f82c4',
  baseBranch: 'main',
  baseCommit: 'abc',
  createdAt: 0,
  state: 'ready',
}
export const status: WorktreeStatus = {
  id: record.id,
  branch: record.branch,
  head: 'def',
  dirty: true,
  staged: 1,
  modified: 1,
  untracked: 2,
  ignored: 1,
  ahead: 3,
  behind: 1,
  conflicts: [],
  operation: null,
  locked: false,
  missing: false,
}

export async function renderUi<T>(
  component: ReactNode | (() => Promise<ReactNode>),
  run: (ui: {
    body: Window['document']['body']
    click: (label: string) => Promise<void>
    render: (node: ReactNode) => Promise<void>
  }) => Promise<T>,
  request?: (channel: string, team: string, input: unknown) => Promise<unknown>,
  apiExtra: Record<string, unknown> = {},
) {
  const dom = new Window()
  const api = { ...(request ? { projectWorkspace: request } : {}), ...apiExtra }
  const values = {
    window: Object.assign(dom, { api }),
    document: dom.document,
    localStorage: dom.localStorage,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    PointerEvent: dom.PointerEvent,
    MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const descriptors = new Map(
    Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = async (node: ReactNode) => {
    await act(async () => {
      root.render(node)
      await Promise.resolve()
      await Promise.resolve()
    })
  }

  try {
    await render(typeof component === 'function' ? await component() : component)

    return await run({
      body: dom.document.body,
      render,
      click: async (label) => {
        const button = [...dom.document.querySelectorAll('button')].find(
          (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
        )

        assert.ok(button, label)
        await act(async () => {
          button.click()
          await Promise.resolve()
          await Promise.resolve()
        })
      },
    })
  } finally {
    await act(async () => {
      root.unmount()
      await Promise.resolve()
    })
    await dom.happyDOM.close()
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}
