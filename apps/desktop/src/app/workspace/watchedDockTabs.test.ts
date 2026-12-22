// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createWorkspaceTab } from '../workspaceTabFactory.ts'

import { exposeDockBrowserTabs } from './store/dockBrowserTabs.ts'
import { createWorkspaceState } from './store/workspaceState.ts'
import { createWorkspaceStore } from './store/workspaceStore.ts'
import {
  agentWebviewPreferences,
  browserViewId,
  isWatchedDockTab,
  paneLayout,
  registerBrowserView,
  setWatchedDockTab,
  watchedTabsOf,
} from './watchedDockTabs.ts'

import type { WebviewTag } from 'electron'

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'

test("mountTab mounts a conversation's tab without showing it", () => {
  const shown = { ...createWorkspaceTab(TEAM), id: 'shown' }
  const watched = { ...createWorkspaceTab(TEAM), id: 'watched' }
  const store = createWorkspaceStore(
    createWorkspaceState({
      chat: {
        tabs: [shown, watched],
        activeTabId: 'shown',
        mountedTabIds: new Set(),
        dockOpen: false,
      },
    }),
  )

  store.actions.mountTab('chat', 'watched')
  store.actions.mountTab('chat', 'not-a-tab')
  const bucket = store.getState().buckets.chat

  assert.deepEqual([...(bucket?.mountedTabIds ?? [])].sort(), ['shown', 'watched'])
  assert.equal(bucket?.activeTabId, 'shown')
  assert.equal(bucket?.dockOpen, false)
})

test("a watched tab's page id arrives once its view attaches, or null in time", async () => {
  const waiting = browserViewId('tab-1', 1000)
  const unregister = registerBrowserView('tab-1', {
    getWebContentsId: () => 42,
  } as unknown as WebviewTag)

  assert.equal(await waiting, 42)
  assert.equal(await browserViewId('tab-1', 10), 42)
  unregister()
  assert.equal(await browserViewId('tab-1', 10), null)
})

test('one phone per tab: a second is refused, and the first keeps its watch', async () => {
  const tab = {
    ...createWorkspaceTab(TEAM),
    id: 'b1',
    active: 'team.browser',
    browserUrl: 'https://user.test/',
  }
  const store = createWorkspaceStore(
    createWorkspaceState({
      chat: { tabs: [tab], activeTabId: 'b1', mountedTabIds: new Set(), dockOpen: false },
    }),
  )
  const globals = globalThis as unknown as { window?: Window }

  globals.window ??= {} as Window
  const unexpose = exposeDockBrowserTabs({
    userId: 'u1',
    getState: store.getState,
    dispatch: store.dispatch,
    actions: store.actions,
  })
  const first = window.nuphosWatchDockTab?.('chat', 'b1', 390, 700)
  const unregister = registerBrowserView('b1', {
    getWebContentsId: () => 7,
  } as unknown as WebviewTag)

  assert.equal(await first, 7)
  assert.equal(await window.nuphosWatchDockTab?.('chat', 'b1', 390, 700), null)
  assert.equal(isWatchedDockTab('b1'), true)
  window.nuphosUnwatchDockTab?.('b1')
  assert.equal(isWatchedDockTab('b1'), false)
  unregister()
  unexpose()
})

test("a conversation's sidebar row knows which of its tabs a phone views", () => {
  setWatchedDockTab('t1', { width: 390, height: 700, sessionId: 'chat-a' })
  setWatchedDockTab('t2', { width: 390, height: 700, sessionId: 'chat-b' })
  assert.deepEqual(watchedTabsOf('chat-a'), ['t1'])
  assert.deepEqual(watchedTabsOf('chat-c'), [])
  setWatchedDockTab('t1', null)
  setWatchedDockTab('t2', null)
  assert.deepEqual(watchedTabsOf('chat-a'), [])
})

test('a watched tab off screen stays laid out invisibly; any other pane is as before', () => {
  const watch = { width: 390, height: 700, sessionId: 'chat' }

  assert.deepEqual(paneLayout(true, true, undefined), {
    className: 'h-full min-w-0 flex flex-col relative',
  })
  assert.deepEqual(paneLayout(false, true, undefined), { className: 'hidden' })
  // On the Mac's screen, a watched tab is left alone.
  assert.equal(paneLayout(true, true, watch).style, undefined)
  // Inactive, or in a closed dock: fixed at the phone's size, transparent.
  for (const [active, dockVisible] of [
    [false, true],
    [true, false],
  ] as const)
    assert.deepEqual(paneLayout(active, dockVisible, watch).style, {
      position: 'fixed',
      left: 0,
      top: 0,
      width: 390,
      height: 700,
      opacity: 0,
      pointerEvents: 'none',
    })
})

test("an agent's tab opens unseen in its conversation's dock, painting at a desktop's size", async () => {
  const shown = { ...createWorkspaceTab(TEAM), id: 'shown' }
  const store = createWorkspaceStore(
    createWorkspaceState({
      chat: { tabs: [shown], activeTabId: 'shown', mountedTabIds: new Set(), dockOpen: false },
    }),
  )
  const globals = globalThis as unknown as { window?: Window }

  globals.window ??= {} as Window
  const unexpose = exposeDockBrowserTabs({
    userId: 'u1',
    getState: store.getState,
    dispatch: store.dispatch,
    actions: store.actions,
  })
  const opened = window.nuphosOpenAgentTab?.('chat', TEAM, 'https://example.com/a?b=1')
  const bucket = () => store.getState().buckets.chat
  const tab = bucket()?.tabs.find((candidate) => candidate.id !== 'shown')

  assert.ok(tab)
  assert.deepEqual([tab.active, tab.browserUrl], ['team.browser', 'https://example.com/a?b=1'])
  const unregister = registerBrowserView(tab.id, {
    getWebContentsId: () => 9,
  } as unknown as WebviewTag)

  assert.deepEqual(await opened, { tab: tab.id, id: 9 })
  assert.equal(bucket()?.activeTabId, 'shown')
  assert.equal(bucket()?.mountedTabIds.has(tab.id), true)
  // Laid out at a desktop's size while out of sight, and no phone's watch.
  assert.deepEqual(
    paneLayout(false, false, { width: 1440, height: 900, sessionId: 'chat', agent: true }).style
      ?.width,
    1440,
  )
  assert.equal(isWatchedDockTab(tab.id), true)
  assert.equal(
    agentWebviewPreferences(tab.id),
    `sandbox=yes,contextIsolation=yes,mexericaAgentTab=${tab.id}`,
  )
  assert.equal(agentWebviewPreferences('shown'), 'sandbox=yes,contextIsolation=yes')
  // An explicit agent token from main overrides the fallback tabId in webpreferences.
  setWatchedDockTab('explicit-tok-tab', {
    width: 1440,
    height: 900,
    sessionId: 'chat',
    agent: true,
    agentToken: 'agent-tab-99',
  })
  assert.equal(
    agentWebviewPreferences('explicit-tok-tab'),
    'sandbox=yes,contextIsolation=yes,mexericaAgentTab=agent-tab-99',
  )
  setWatchedDockTab('explicit-tok-tab', null)
  assert.deepEqual(watchedTabsOf('chat'), [])
  setWatchedDockTab(tab.id, null)
  unregister()
  unexpose()
})

test("an agent's show readies its tab without leaving the management page in front of the chat", () => {
  const web = (id: string) => ({
    ...createWorkspaceTab(TEAM),
    id,
    active: 'team.browser' as const,
  })
  const store = createWorkspaceStore(
    createWorkspaceState({
      chat: {
        tabs: [web('front'), web('agent')],
        activeTabId: 'front',
        mountedTabIds: new Set(),
        dockOpen: false,
      },
    }),
  )
  const globals = globalThis as unknown as { window?: Window }

  globals.window ??= {} as Window
  const unexpose = exposeDockBrowserTabs({
    userId: 'u1',
    getState: store.getState,
    dispatch: store.dispatch,
    actions: store.actions,
  })

  store.actions.selectSession('chat', { teamId: TEAM })
  store.actions.openMainPage(TEAM)
  assert.equal(window.nuphosShowAgentTab?.('chat', 'agent'), 'background')
  assert.equal(store.getState().mainPageOpen, true)
  assert.equal(store.getState().buckets.chat.activeTabId, 'agent')
  assert.equal(store.getState().buckets.chat.dockOpen, true)
  store.actions.selectSession('chat')
  assert.equal(window.nuphosShowAgentTab?.('chat', 'agent'), 'visible')
  assert.equal(window.nuphosShowAgentTab?.('chat', 'gone'), null)
  unexpose()
})
