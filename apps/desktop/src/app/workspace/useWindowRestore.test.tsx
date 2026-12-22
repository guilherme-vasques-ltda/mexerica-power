import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { SplitLayout } from './splitLayout'
import type { WorkspaceState } from './store/workspaceState'
import type { WorkspaceStore } from './store/workspaceStore'
import type { WindowSurface } from '../../api/window-shell'

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const saved: WindowSurface = {
  layout: { id: 'primary' },
  activeId: 'primary',
  panes: {
    primary: {
      sessionId: 'chat-1',
      readOnly: false,
      teamId: TEAM,
      mainPageOpen: false,
      dockOpen: false,
      taskSessionId: 'task-1',
    },
  },
}
const refusal = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'made up', code })}`)

const dom = new Window()
const calls: string[] = []
const reported: WindowSurface[] = []
const reply = { current: (_sessionId: string): Promise<unknown> => Promise.resolve({}) }
const bridge: Record<string, unknown> = {
  takeWindowSurface: async () => saved,
  reportWindowSurface: (surface: WindowSurface) => reported.push(surface),
  agentGetConversation: (sessionId: string) => {
    calls.push(sessionId)

    return reply.current(sessionId)
  },
}
const browser: Record<string, unknown> = {
  window: Object.assign(dom, {
    // Anything but reading is a failure: a restore sends, runs and retries nothing.
    api: new Proxy(bridge, {
      get: (target, name) =>
        target[String(name)] ??
        (() => {
          calls.push(`unexpected:${String(name)}`)
        }),
    }),
  }),
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { createWorkspaceStore } = await import('./store/workspaceStore')
const { useWindowRestore } = await import('./useWindowRestore')

async function relaunch(respond: typeof reply.current, during?: (store: WorkspaceStore) => void) {
  calls.length = 0
  reported.length = 0
  reply.current = respond
  const store = createWorkspaceStore()
  const stores = new Map([['primary', store]])
  const seeds = new Map<string, WorkspaceState>()

  store.actions.retainTeams([TEAM], TEAM)
  const Shell = () => {
    const [layout, setLayout] = useState<SplitLayout>({ id: 'primary' })
    const [activeId, setActiveId] = useState('primary')

    useWindowRestore({
      layout,
      setLayout,
      activeId,
      setActiveId,
      stores,
      seeds,
      close: () => assert.fail('the last pane never closes'),
    })

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(async () => root.render(createElement(Shell)))
  during?.(store)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  return { store, unmount: () => act(() => root.unmount()) }
}

test('a relaunch reopens the exact conversation and Task by reading alone', async () => {
  const { store, unmount } = await relaunch(async () => ({}))

  assert.equal(store.getState().sessionId, 'chat-1')
  assert.equal(store.getState().taskSessionId, 'task-1')
  assert.deepEqual(calls, ['chat-1', 'task-1'])
  assert.deepEqual(reported.at(-1), saved)
  await unmount()
})

test('a Task that is gone or refused leaves its conversation open', async () => {
  for (const code of ['not_found', 'forbidden']) {
    const { store, unmount } = await relaunch(async (id) => {
      if (id === 'task-1') throw refusal(code)

      return {}
    })

    assert.equal(store.getState().sessionId, 'chat-1')
    assert.equal(store.getState().taskSessionId, null)
    assert.equal(reported.at(-1)?.panes.primary.taskSessionId, undefined)
    await unmount()
  }
})

test('an outage neither opens an unconfirmed Task nor overwrites the saved destination', async () => {
  let down = true
  const { store, unmount } = await relaunch(async (id) => {
    if (id === 'task-1' && down) throw refusal('unreachable')

    return {}
  })

  assert.equal(store.getState().taskSessionId, null)
  assert.deepEqual(reported, [])
  down = false
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5100))
  })
  assert.equal(store.getState().taskSessionId, 'task-1')
  assert.deepEqual(reported.at(-1), saved)
  await unmount()
}, 10_000)

test('a new chat started while the Task is unanswered stays open', async () => {
  let down = true
  const { store, unmount } = await relaunch(async (id) => {
    if (id === 'task-1' && down) throw refusal('unreachable')

    return {}
  })

  store.actions.selectSession(null, { teamId: TEAM })
  down = false
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5100))
  })
  assert.equal(store.getState().sessionId, null)
  assert.equal(store.getState().taskSessionId, null)
  await unmount()
}, 10_000)

test('a person who moved on is not pulled back to the Task', async () => {
  const confirmed = Promise.withResolvers<unknown>()
  const { store, unmount } = await relaunch(
    (id) => (id === 'task-1' ? confirmed.promise : Promise.resolve({})),
    (current) => current.actions.selectSession('chat-2', { teamId: TEAM }),
  )

  await act(async () => {
    confirmed.resolve({})
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assert.equal(store.getState().sessionId, 'chat-2')
  assert.equal(store.getState().taskSessionId, null)
  assert.equal(reported.at(-1)?.panes.primary.sessionId, 'chat-2')
  await unmount()
})
