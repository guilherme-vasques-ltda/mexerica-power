import assert from 'node:assert/strict'
import { before, beforeEach, mock, test } from 'node:test'

import type { WindowAgentApi } from '../../api/window-agent'
import type { StartChatCtx } from '../../components/agent/panel/startChat.ts'
import type { Tab } from '../../components/agent/panel/model'
import type { PermissionMode } from '../../lib/permissionMode.ts'

let runStartChatWith: typeof import('../../components/agent/panel/startChat.ts').runStartChatWith
const requests: Parameters<WindowAgentApi['agentStart']>[0][] = []
const stored = new Map<string, string>()
let server: () => Promise<boolean> = () => Promise.resolve(true)
let asked = 0

before(async () => {
  mock.module('../../activeCanvas.ts', { namedExports: { canvasAtSend: () => {} } })
  mock.module('../../lib/analytics.ts', {
    namedExports: { track: () => {}, trackError: () => {} },
  })
  mock.module('../../components/ui/toast.ts', {
    namedExports: { toast: { apiError: () => {}, error: () => {} } },
  })
  mock.module('../../components/agent/panel/credentialAccess.ts', {
    namedExports: { credentialSelectionSignature: JSON.stringify },
  })
  mock.module('../../lib/frontendErrorReporter.ts', {
    namedExports: { reportFrontendError: () => {} },
  })
  mock.module('../../lib/ownedAgentStreams.ts', {
    namedExports: { markOwnedAgentStream: () => {} },
  })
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
        mexericaCatastropheGuard: () => {
          asked++

          return server()
        },
      },
    },
  })
  ;({ runStartChatWith } = await import('../../components/agent/panel/startChat.ts'))
})

beforeEach(() => {
  requests.length = 0
  stored.clear()
  asked = 0
})

/** Opens a conversation from a composer whose state still says `mode`, as one opened earlier. */
function openConversation(mode: PermissionMode) {
  const view = { bypass: {} as Record<string, boolean>, tabs: { current: [] as Tab[] } }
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
    newConversationCredentialAccess: {},
    defaultPermissionMode: mode,
    credentialAccessRef: { current: new Map() },
    lastCredentialSyncedRef: { current: new Map() },
    uploadingTabsRef: { current: new Set() },
    kubeContextRef: { current: null },
    urlRef: { current: undefined },
    setActiveId: () => {},
    setBypassBySession: (update: (prev: Record<string, boolean>) => Record<string, boolean>) => {
      view.bypass = update(view.bypass)
    },
    tabsRef: view.tabs,
    setTabs: (update: (prev: Tab[]) => Tab[]) => {
      view.tabs.current = update(view.tabs.current)
    },
    syncTranscriptNow: () => {},
  } as unknown as StartChatCtx

  assert.equal(runStartChatWith(ctx, 'Hello'), true)

  return view
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

/** A server whose answer waits until the test releases it. */
function heldServer() {
  const answer = Promise.withResolvers<boolean>()

  server = () => answer.promise

  return answer.resolve
}

async function firstTurn(mode: PermissionMode) {
  const view = openConversation(mode)

  await settle()
  assert.equal(requests.length, 1)

  return { sent: requests[0].permissionMode, shown: Object.values(view.bypass)[0] }
}

test('a server that stopped announcing the check gets a new conversation that asks first', async () => {
  stored.set('mexerica.approvalDefaultNotice', '1')
  server = () => Promise.resolve(false)

  assert.deepEqual(await firstTurn('bypass'), { sent: 'auto', shown: false })
  assert.equal(asked, 1)
})

test('no answer from the server asks first', async () => {
  stored.set('mexerica.approvalDefaultNotice', '1')
  server = () => Promise.reject(new Error('offline'))

  assert.deepEqual(await firstTurn('bypass'), { sent: 'auto', shown: false })
})

test('a server that still announces it keeps automatic approval', async () => {
  stored.set('mexerica.approvalDefaultNotice', '1')
  server = () => Promise.resolve(true)

  assert.deepEqual(await firstTurn('bypass'), { sent: 'bypass', shown: true })
  assert.equal(asked, 1)
})

test('Ask first picked in another composer wins over this one’s older state', async () => {
  stored.set('mexerica.approvalDefaultNotice', '1')
  stored.set('nuphos.agentPermissionMode', 'auto')

  assert.deepEqual(await firstTurn('bypass'), { sent: 'auto', shown: false })
  assert.equal(asked, 0)
})

test('without the notice on record, nothing saved asks first', async () => {
  assert.deepEqual(await firstTurn('bypass'), { sent: 'auto', shown: false })
})

test('a saved pick of automatic approval goes as it is, and Ask first is never upgraded', async () => {
  stored.set('nuphos.agentPermissionMode', 'bypass')
  assert.deepEqual(await firstTurn('bypass'), { sent: 'bypass', shown: true })
  requests.length = 0
  stored.set('mexerica.approvalDefaultNotice', '1')
  stored.delete('nuphos.agentPermissionMode')
  assert.deepEqual(await firstTurn('auto'), { sent: 'auto', shown: false })
  assert.equal(asked, 0)
})

test('Ask first picked while the server is being asked wins over its answer', async () => {
  stored.set('mexerica.approvalDefaultNotice', '1')
  const answer = heldServer()
  const view = openConversation('bypass')

  await settle()
  stored.set('nuphos.agentPermissionMode', 'auto')
  answer(true)
  await settle()

  assert.equal(requests.length, 1)
  assert.equal(requests[0].permissionMode, 'auto')
  assert.equal(Object.values(view.bypass)[0], false)
})

test('Stop pressed while the server is being asked keeps the turn from starting', async () => {
  stored.set('mexerica.approvalDefaultNotice', '1')
  const answer = heldServer()
  const view = openConversation('bypass')

  await settle()
  view.tabs.current = view.tabs.current.map((tab) => ({ ...tab, phase: 'stopping' }))
  answer(true)
  await settle()

  assert.equal(requests.length, 0)
  assert.deepEqual(
    view.tabs.current.map(({ streaming, streamId, phase }) => ({ streaming, streamId, phase })),
    [{ streaming: false, streamId: null, phase: null }],
  )
})
