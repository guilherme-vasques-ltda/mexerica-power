// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createWorkspaceTab } from '../../workspaceTabFactory.ts'
import { isWatchedDockTab, setWatchedDockTab } from '../watchedDockTabs.ts'

import { exposeDockBrowserTabs } from './dockBrowserTabs.ts'
import { dockMirror } from './dockMirror.ts'
import { createWorkspaceState } from './workspaceState.ts'

import type { TabBucket } from './workspaceState'
import type { WorkspaceTabState } from '../../workspaceTabState'

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'

function pageTab(
  id: string,
  active: string,
  extra: Partial<WorkspaceTabState> = {},
): WorkspaceTabState {
  const tab = createWorkspaceTab(TEAM)
  const snapshot = {
    ...tab.navHistory[0],
    active,
    ...(extra.browserUrl ? { browserUrl: extra.browserUrl } : {}),
  }

  return {
    ...tab,
    id,
    active,
    navHistory: [snapshot],
    navHistoryIndex: 0,
    ...extra,
  } as WorkspaceTabState
}

const bucket = (tabs: WorkspaceTabState[], activeTabId: string): TabBucket => ({
  tabs,
  activeTabId,
  mountedTabIds: new Set(),
  dockOpen: true,
})

test("mirrors every page in the conversation's dock except New Tab, with the tab in front", () => {
  const state = createWorkspaceState({
    chat: bucket(
      [
        pageTab('b1', 'team.browser', {
          browserUrl: 'https://example.com/',
          restoredTitle: 'Example',
        }),
        pageTab('t1', 'team.terminal'),
        pageTab('n1', 'team.new-tab'),
      ],
      't1',
    ),
  })
  const mirror = dockMirror(state, 'chat', [])

  assert.deepEqual(
    mirror.tabs.map(({ id, kind, title, url }) => ({ id, kind, title, url })),
    [
      { id: 'b1', kind: 'team.browser', title: 'Example', url: 'https://example.com/' },
      { id: 't1', kind: 'team.terminal', title: 'Terminal', url: undefined },
    ],
  )
  assert.ok(mirror.tabs[1]?.href.startsWith(`/teams/${TEAM}/terminal`))
  assert.equal(mirror.activeTabId, 't1')
  assert.deepEqual(dockMirror(state, 'other', []), { tabs: [], activeTabId: null, recent: [] })
})

test("Recent is the Mac's dock history, most frecent first, with a browser page's address", () => {
  const now = Date.now()
  const history = [
    { href: `/teams/${TEAM}/runtimes`, title: 'Runtimes', count: 1, openedAt: now - 60_000 },
    {
      href: `/teams/${TEAM}/browser?url=${encodeURIComponent('http://localhost:3000/')}`,
      title: 'Browser',
      count: 5,
      openedAt: now,
    },
  ]

  assert.deepEqual(dockMirror(createWorkspaceState({}), 'chat', history, now).recent, [
    { href: history[1]?.href, title: 'Browser', url: 'http://localhost:3000/' },
    { href: `/teams/${TEAM}/runtimes`, title: 'Runtimes' },
  ])
})

test("the phone opens and closes pages only in this team and this conversation's dock", () => {
  const opened: [string, WorkspaceTabState][] = []
  const closed: string[] = []
  const state = createWorkspaceState({ chat: bucket([pageTab('t1', 'team.terminal')], 't1') })
  const globals = globalThis as unknown as { window?: Window }

  globals.window ??= {} as Window
  const unexpose = exposeDockBrowserTabs({
    userId: 'u1',
    getState: () => state,
    dispatch: () => assert.fail('opening a phone tab should use openTabInSession'),
    actions: {
      mountTab: () => {},
      closeTab: (id) => closed.push(id),
      openTabInSession: (session, tab) => opened.push([session, tab]),
    },
  })

  assert.equal(window.nuphosOpenDockTab?.('chat', TEAM, { href: '/teams/other-team/files' }), null)
  const id = window.nuphosOpenDockTab?.('chat', TEAM, { href: `/teams/${TEAM}/files` })

  assert.equal(opened[0]?.[0], 'chat')
  assert.equal(opened[0]?.[1].id, id)
  assert.equal(opened[0]?.[1].active, 'team.files')
  window.nuphosOpenDockTab?.('chat', TEAM, { page: 'team.plans' })
  assert.equal(opened[1]?.[1].active, 'team.plans')
  assert.equal(window.nuphosCloseDockTab?.('chat', 'not-here'), false)
  assert.equal(window.nuphosCloseDockTab?.('chat', 't1'), true)
  assert.deepEqual(closed, ['t1'])
  unexpose()
})

test('nuphosCloseDockTab with onlyIfHidden refuses to close a currently visible dock tab (MEP-909)', () => {
  const closed: string[] = []
  let state = {
    ...createWorkspaceState({ chat: bucket([pageTab('b1', 'team.browser')], 'b1') }),
    sessionId: 'chat',
  }
  const globals = globalThis as unknown as { window?: Window }

  globals.window ??= {} as Window
  const unexpose = exposeDockBrowserTabs({
    userId: 'u1',
    getState: () => state,
    actions: {
      mountTab: () => {},
      closeTab: (id) => {
        closed.push(id)
        state = {
          ...state,
          buckets: {
            ...state.buckets,
            chat: {
              ...state.buckets.chat,
              tabs: state.buckets.chat.tabs.filter((tab) => tab.id !== id),
            },
          },
        }
      },
      openTabInSession: () => {},
    },
  })

  try {
    // Active tab in the visible open dock is not closed by an idle sweep.
    assert.equal(window.nuphosCloseDockTab?.('chat', 'b1', { onlyIfHidden: true }), false)
    assert.deepEqual(closed, [])

    // Once the user switches away or closes the dock, onlyIfHidden closes it.
    state = {
      ...state,
      buckets: {
        ...state.buckets,
        chat: { ...state.buckets.chat, dockOpen: false },
      },
    }
    assert.equal(window.nuphosCloseDockTab?.('chat', 'b1', { onlyIfHidden: true }), true)
    assert.deepEqual(closed, ['b1'])
  } finally {
    unexpose()
  }
})

test('nuphosCloseDockTab with closeRequestId requires synchronous main confirmation and fails closed (MEP-909)', () => {
  const closed: string[] = []
  const confirmCalls: [string, string][] = []
  let allowClose = false
  let state = {
    ...createWorkspaceState({ chat: bucket([pageTab('b1', 'team.browser')], 'b1') }),
    sessionId: 'chat',
  }
  const globals = globalThis as unknown as {
    window?: Window & { api?: { confirmIdleTabClose?: (id: string, requestId: string) => boolean } }
  }

  globals.window ??= {} as Window
  const previousApi = globals.window.api
  const unexpose = exposeDockBrowserTabs({
    userId: 'u1',
    getState: () => state,
    actions: {
      mountTab: () => {},
      closeTab: (id) => {
        closed.push(id)
        state = {
          ...state,
          buckets: {
            ...state.buckets,
            chat: {
              ...state.buckets.chat,
              tabs: state.buckets.chat.tabs.filter((tab) => tab.id !== id),
            },
          },
        }
      },
      openTabInSession: () => {},
    },
  })

  try {
    globals.window.api = {
      confirmIdleTabClose: (id, requestId) => {
        confirmCalls.push([id, requestId])

        return allowClose
      },
    }

    // While visible, onlyIfHidden aborts before asking main to commit the lease.
    assert.equal(
      window.nuphosCloseDockTab?.('chat', 'b1', { onlyIfHidden: true, closeRequestId: 'req-1' }),
      false,
    )
    assert.deepEqual(confirmCalls, [])
    assert.deepEqual(closed, [])

    // Hidden, but main revokes/rejects the lease -> renderer must NOT close the tab.
    state = {
      ...state,
      buckets: {
        ...state.buckets,
        chat: { ...state.buckets.chat, dockOpen: false },
      },
    }
    assert.equal(
      window.nuphosCloseDockTab?.('chat', 'b1', { onlyIfHidden: true, closeRequestId: 'req-1' }),
      false,
    )
    assert.deepEqual(confirmCalls, [['b1', 'req-1']])
    assert.deepEqual(closed, [])

    // Missing preload bridge fails closed when closeRequestId is present.
    globals.window.api = undefined
    assert.equal(
      window.nuphosCloseDockTab?.('chat', 'b1', { onlyIfHidden: true, closeRequestId: 'req-1' }),
      false,
    )
    assert.deepEqual(closed, [])

    // Once main atomically commits the lease (returns true), renderer closes the tab.
    allowClose = true
    globals.window.api = {
      confirmIdleTabClose: (id, requestId) => {
        confirmCalls.push([id, requestId])

        return allowClose
      },
    }
    assert.equal(
      window.nuphosCloseDockTab?.('chat', 'b1', { onlyIfHidden: true, closeRequestId: 'req-2' }),
      true,
    )
    assert.deepEqual(confirmCalls, [
      ['b1', 'req-1'],
      ['b1', 'req-2'],
    ])
    assert.deepEqual(closed, ['b1'])
  } finally {
    globals.window.api = previousApi
    unexpose()
  }
})

test('nuphosCloseDockTab distinguishes confirmed non-removal from removal after confirmIdleTabClose (MEP-909)', () => {
  let state = {
    ...createWorkspaceState({
      chat: {
        ...bucket([pageTab('b1', 'team.browser')], 'b1'),
        dockOpen: false,
      },
    }),
    sessionId: 'chat',
  }
  let mode: 'throw-before-remove' | 'noop' | 'throw-after-remove' = 'throw-before-remove'
  const globals = globalThis as unknown as {
    window?: Window & { api?: { confirmIdleTabClose?: (id: string, requestId: string) => boolean } }
  }

  globals.window ??= {} as Window
  const previousApi = globals.window.api
  const unexpose = exposeDockBrowserTabs({
    userId: 'u1',
    getState: () => state,
    actions: {
      mountTab: () => {},
      closeTab: (id) => {
        if (mode === 'throw-before-remove') throw new Error('reducer exploded')
        if (mode === 'noop') return
        state = {
          ...state,
          buckets: {
            ...state.buckets,
            chat: {
              ...state.buckets.chat,
              tabs: state.buckets.chat.tabs.filter((tab) => tab.id !== id),
            },
          },
        }
        throw new Error('subscriber exploded after removal')
      },
      openTabInSession: () => {},
    },
  })

  try {
    globals.window.api = { confirmIdleTabClose: () => true }

    // Exception before removal leaves tab in store -> explicitly returns false (confirmed not removed).
    assert.equal(
      window.nuphosCloseDockTab?.('chat', 'b1', {
        onlyIfHidden: true,
        closeRequestId: 'req-throw',
      }),
      false,
    )

    // Silent no-op leaving tab in store -> explicitly returns false (confirmed not removed).
    mode = 'noop'
    assert.equal(
      window.nuphosCloseDockTab?.('chat', 'b1', { onlyIfHidden: true, closeRequestId: 'req-noop' }),
      false,
    )

    // Exception AFTER tab was removed from store -> returns true so main keeps committed-closing guard
    // and clears any watchedDockTabs entry left behind by the throwing subscriber.
    setWatchedDockTab('b1', { width: 1440, height: 900, sessionId: 'chat', agent: true })
    mode = 'throw-after-remove'
    assert.equal(
      window.nuphosCloseDockTab?.('chat', 'b1', {
        onlyIfHidden: true,
        closeRequestId: 'req-removed',
      }),
      true,
    )
    assert.equal(isWatchedDockTab('b1'), false)
  } finally {
    setWatchedDockTab('b1', null)
    globals.window.api = previousApi
    unexpose()
  }
})
