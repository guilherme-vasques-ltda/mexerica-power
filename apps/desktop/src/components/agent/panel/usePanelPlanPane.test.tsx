import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'

const react = await import('react')
const apiModule = await import('../../../api')
const reactQuery = await import('@tanstack/react-query')
let listCalls = 0
const cleanups: (() => void)[] = []

mock.module('react', () => ({
  ...react,
  useCallback: (fn: unknown) => fn,
  useEffect: (fn: () => undefined | (() => void)) => {
    const cleanup = fn()

    if (cleanup) cleanups.push(cleanup)
  },
  useMemo: (fn: () => unknown) => fn(),
  useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
  useRef: (value: unknown) => ({ current: value }),
  useState: (value: unknown) => [typeof value === 'function' ? value() : value, () => undefined],
}))
mock.module('../../../api', () => ({
  ...apiModule,
  api: {
    agentListPlans: async () => {
      listCalls++

      return { plans: [] }
    },
  },
}))
// The sidebar's listing, as the query cache holds it.
let listed: { sessionId: string; title: string }[] = []

mock.module('@tanstack/react-query', () => ({
  ...reactQuery,
  useQuery: ({ select }: { select: (rows: typeof listed) => unknown }) => ({
    data: select(listed),
  }),
}))
const { usePanelPlanPane } = await import('./usePanelPlanPane')

test('a streaming conversation without a Plan does not list Plans', async () => {
  listCalls = 0
  usePanelPlanPane({
    activeId: 'tab',
    activeTab: { sessionId: 'session', streaming: true, messages: [] },
    teamId: 'team',
    panelRootRef: { current: null },
    credentialAccessRef: { current: new Map() },
    lastCredentialSyncedRef: { current: new Map() },
    visible: false,
    variant: 'page',
  } as never)
  await new Promise((resolve) => setImmediate(resolve))
  for (const cleanup of cleanups.splice(0)) cleanup()
  assert.equal(listCalls, 0)
})

test('the titlebar is told the name the sidebar lists the Task by', () => {
  const reported: string[] = []
  const acc = {
    activeId: 'tab',
    activeTab: { sessionId: 'session', title: 'Check why the weekly sales repor…', messages: [] },
    teamId: 'team',
    panelRootRef: { current: null },
    credentialAccessRef: { current: new Map() },
    lastCredentialSyncedRef: { current: new Map() },
    visible: false,
    variant: 'page',
    onTitleChange: (title: string) => reported.push(title),
  } as never

  // Not listed yet: the panel's own name for it.
  listed = []
  usePanelPlanPane(acc)
  // Its agent renamed it, which only the listing hears of.
  listed = [{ sessionId: 'session', title: 'Audit weekly report totals' }]
  usePanelPlanPane(acc)
  for (const cleanup of cleanups.splice(0)) cleanup()
  assert.deepEqual(reported, ['Check why the weekly sales repor…', 'Audit weekly report totals'])
})

test('a locate that runs out of tries says the target is gone', () => {
  const told: string[] = []
  const consumed = { count: 0 }
  const ticks: (() => void)[] = []
  const win = globalThis as unknown as { window: unknown }
  const before = win.window

  mock.module('../../ui/toast', () => ({ toast: { info: (text: string) => told.push(text) } }))
  win.window = {
    setInterval: (run: () => void) => void ticks.push(run),
    clearInterval: () => {},
  }
  try {
    listed = []
    usePanelPlanPane({
      activeId: 'tab',
      activeTab: { sessionId: 'session', messages: [] },
      teamId: 'team',
      panelRootRef: { current: null },
      credentialAccessRef: { current: new Map() },
      lastCredentialSyncedRef: { current: new Map() },
      visible: false,
      variant: 'page',
      pendingLocate: {
        sessionId: 'session',
        target: { toolCallId: 'c1' },
        missingNotice: 'It is gone.',
      },
      onLocateConsumed: () => {
        consumed.count += 1
      },
    } as never)
    for (let i = 0; i < 20; i++) ticks[0]()
    assert.deepEqual(told, ['It is gone.'])
    assert.ok(consumed.count >= 1)
  } finally {
    win.window = before
  }
})

test('a notification’s locate reaches the pane that shows its conversation, once', async () => {
  const { setNotificationLocate, useNotificationLocate } =
    await import('../../../mexerica/notification-target/locateStore')
  const told: string[] = []
  const ticks: { pane: string; run: () => void }[] = []
  const win = globalThis as unknown as { window: unknown }
  const before = win.window
  const usePane = (name: string, sessionId: string) =>
    usePanelPlanPane({
      activeId: name,
      activeTab: { sessionId, messages: [] },
      teamId: 'team',
      panelRootRef: { current: null },
      credentialAccessRef: { current: new Map() },
      lastCredentialSyncedRef: { current: new Map() },
      visible: false,
      variant: 'page',
    } as never)

  mock.module('../../ui/toast', () => ({ toast: { info: (text: string) => told.push(text) } }))
  listed = []
  setNotificationLocate({
    click: 7,
    sessionId: 'conversation-b',
    target: { toolCallId: 'c1' },
    missingNotice: 'It is gone.',
    stillGo: () => true,
  })
  try {
    const showPane = (name: string) => {
      win.window = {
        setInterval: (run: () => void) => void ticks.push({ pane: name, run }),
        clearInterval: () => {},
      }
    }

    showPane('left')
    usePane('left', 'conversation-a')
    showPane('right')
    usePane('right', 'conversation-b')
    assert.deepEqual(
      ticks.map((tick) => tick.pane),
      ['right'],
    )
    for (let i = 0; i < 20; i++) ticks[0].run()
    assert.deepEqual(told, ['It is gone.'])
    assert.equal(useNotificationLocate('conversation-b'), null)
  } finally {
    win.window = before
    setNotificationLocate(null)
  }
})

test('a notification’s locate whose account, team or click is no longer current looks for nothing', async () => {
  const { currentNotificationLocate, setNotificationLocate } =
    await import('../../../mexerica/notification-target/locateStore')
  const told: string[] = []
  const looked: string[] = []
  const ticks: (() => void)[] = []
  const win = globalThis as unknown as { window: unknown }
  const before = win.window
  let current = true

  mock.module('../../ui/toast', () => ({ toast: { info: (text: string) => told.push(text) } }))
  win.window = {
    setInterval: (run: () => void) => void ticks.push(run),
    clearInterval: () => {},
  }
  listed = []
  setNotificationLocate({
    click: 8,
    sessionId: 'conversation-b',
    target: { toolCallId: 'c1' },
    missingNotice: 'It is gone.',
    stillGo: () => current,
  })
  try {
    usePanelPlanPane({
      activeId: 'pane',
      activeTab: { sessionId: 'conversation-b', messages: [] },
      teamId: 'team',
      panelRootRef: {
        get current() {
          looked.push('root')

          return null
        },
      },
      credentialAccessRef: { current: new Map() },
      lastCredentialSyncedRef: { current: new Map() },
      visible: false,
      variant: 'page',
    } as never)
    ticks[0]()
    const looks = looked.length

    assert.ok(looks > 0)
    assert.ok(currentNotificationLocate())
    current = false
    ticks[0]()
    assert.equal(looked.length, looks)
    assert.deepEqual(told, [])
    assert.equal(currentNotificationLocate(), null)
  } finally {
    win.window = before
    setNotificationLocate(null)
  }
})
