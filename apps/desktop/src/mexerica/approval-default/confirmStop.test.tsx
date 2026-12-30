import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import * as React from 'react'

import type { WindowAgentApi } from '../../api/window-agent'
import type { Tab } from '../../components/agent/panel/model'
import type { StartChatCtx } from '../../components/agent/panel/startChat'

// The real first send and the real Stop, outside a renderer: `useCallback` is the identity and the
// bridge to the server is replaced, so the test sees what reached it.
const requests: Parameters<WindowAgentApi['agentStart']>[0][] = []
const stopped: string[] = []
const stored = new Map<string, string>([['mexerica.approvalDefaultNotice', '1']])
const answer = Promise.withResolvers<boolean>()

mock.module('react', () => ({
  ...React,
  useCallback: <T,>(fn: T) => fn,
  useEffect: () => {},
  useLayoutEffect: () => {},
  useRef: <T,>(current: T) => ({ current }),
}))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: () => {}, error: () => {}, info: () => {} },
}))
mock.module('../../activeCanvas', () => ({ canvasAtSend: () => {} }))
mock.module('../../lib/analytics', () => ({ track: () => {}, trackError: () => {} }))
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { languages: ['en'] } })
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  },
})
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    addEventListener: () => {},
    api: {
      agentStart: (args: Parameters<WindowAgentApi['agentStart']>[0]) => {
        requests.push(args)

        return Promise.resolve()
      },
      mexericaCatastropheGuard: () => answer.promise,
      agentCancelRuntime: (sessionId: string) => {
        stopped.push(sessionId)

        return Promise.reject(new Error('Conversation not found'))
      },
    },
  },
})

const { runStartChatWith } = await import('../../components/agent/panel/startChat')
const { usePanelQueueWatchdogs } =
  await import('../../components/agent/panel/usePanelQueueWatchdogs')
const { emptyCredentialAccess } = await import('../../components/agent/panel/credentialAccess')

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('Stop answered with "not found" while the server is being asked still keeps the turn from starting', async () => {
  const tabsRef = { current: [] as Tab[] }
  const setTabs = (update: (prev: Tab[]) => Tab[]) => {
    tabsRef.current = update(tabsRef.current)
  }
  const ctx = {
    teamId: 'team',
    newConversationRuntime: {
      id: 'instance',
      provider: 'claude-code',
      label: 'Claude Code',
      status: 'active',
      kind: 'managed',
      createdAt: '',
    },
    newConversationSessionConfig: {},
    newConversationCredentialAccess: emptyCredentialAccess(),
    defaultPermissionMode: 'bypass',
    credentialAccessRef: { current: new Map() },
    lastCredentialSyncedRef: { current: new Map() },
    uploadingTabsRef: { current: new Set() },
    kubeContextRef: { current: null },
    urlRef: { current: undefined },
    setActiveId: () => {},
    setBypassBySession: () => {},
    tabsRef,
    setTabs,
    syncTranscriptNow: () => {},
  } as unknown as StartChatCtx

  assert.equal(runStartChatWith(ctx, 'Hello'), true)
  const [tab] = tabsRef.current
  const { stopActive } = usePanelQueueWatchdogs({
    activeId: tab.id,
    activeTab: tab,
    panelRootRef: { current: null },
    setTabs,
    tabsRef,
    teamIdRef: { current: 'team' },
  } as unknown as Parameters<typeof usePanelQueueWatchdogs>[0])

  stopActive()
  await settle()
  assert.deepEqual(stopped, [tab.sessionId])
  assert.equal(tabsRef.current[0].phase, null)

  answer.resolve(true)
  await settle()

  assert.equal(requests.length, 0)
  assert.equal(tabsRef.current[0].streaming, false)
})
