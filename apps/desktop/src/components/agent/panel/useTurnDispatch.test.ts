// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import type { RuntimeInstance } from '../../../types/runtime.ts'
import type { StartChatCtx } from './startChat.ts'
import type { Message, Tab } from './model.ts'

// The hook is the shell around these. Each is replaced so a test can see what a
// send decided to do, with no server and no agent run behind it.
const toasts: { title: string; detail?: string }[] = []
const sent: { tabId: string; text: string; filePaths: string[] }[] = []
// The runtime each new conversation was opened with.
const started: (RuntimeInstance | null | undefined)[] = []
const settings: Pick<StartChatCtx, 'defaultPermissionMode' | 'newConversationSessionConfig'>[] = []
// A first send on a just-started local runtime waits on this, as the catalog does.
let listed: (() => Promise<RuntimeInstance | null>) | null = null
// What the device was asked to keep instead of sending, and whether it has a connection.
const kept: { sessionId: string; filePaths: string[]; request: { runtimeId?: string } }[] = []
let offline = false
let packageReady = true
const checkedPackages: { teamId: string; botId: string }[] = []
let useTurnDispatch: typeof import('./useTurnDispatch.ts').useTurnDispatch

before(async () => {
  // The hooks run outside a renderer here, so `useCallback` is the identity;
  // everything else stays real for the modules this graph pulls in.
  const react = await import('react')

  mock.module('react', { namedExports: { ...react, useCallback: (fn: unknown) => fn } })
  mock.module('../../../hooks/useStableCallback.ts', {
    namedExports: { useStableCallback: (fn: unknown) => fn },
  })
  mock.module('./model.ts', { namedExports: { HOME_TAB_ID: 'home' } })
  mock.module('./textUtils.ts', {
    namedExports: { fileNameFromPath: (path: string) => path, getAgentLocale: () => 'en' },
  })
  mock.module('../../../mexerica/files/keep-send.ts', {
    namedExports: {
      keepsTurns: () => true,
      keepsNow: () => offline,
      keepSend: async (
        { sessionId }: { sessionId: string },
        _message: Message,
        filePaths: string[],
        request: { runtimeId?: string },
      ) => {
        kept.push({ sessionId, filePaths, request })

        return true
      },
    },
  })
  mock.module('../../../hooks/useCurrentUser.ts', { namedExports: { useCurrentUser: () => null } })
  mock.module('../../ui/toast.ts', {
    namedExports: {
      toast: {
        error: (title: string, detail?: string) => toasts.push({ title, detail }),
        apiError: () => {},
        info: () => {},
      },
    },
  })
  // Attachments are made on the way into the dispatcher, which is replaced below.
  mock.module('./attachments.ts', {
    namedExports: {
      makeAttachmentTurn: (text: string) => ({
        messageId: 'attachment',
        optimisticPart: () => null,
        buildUserMsg: (): Message => ({ id: 'attachment', role: 'user', parts: [] }),
        runUpload: () => Promise.resolve(null),
      }),
    },
  })
  // The real dispatcher renders the user's message synchronously, before its
  // first await, which is what "the send owns the draft" means here.
  mock.module('./dispatchTurn.ts', {
    namedExports: {
      runDispatchTurn: (_ctx: unknown, tabId: string, text: string, filePaths: string[]) => {
        sent.push({ tabId, text, filePaths })

        return Promise.resolve()
      },
    },
  })
  // The real steering puts the message in the queue strip synchronously too.
  mock.module('./useSteering.ts', {
    namedExports: {
      useSteering: () => (tabId: string, text: string, filePaths: string[]) => {
        sent.push({ tabId, text, filePaths })

        return Promise.resolve()
      },
    },
  })
  mock.module('./useQueueActions.ts', {
    namedExports: {
      useQueueActions: () => ({
        steerQueued: () => {},
        removeQueued: () => {},
        moveQueuedUp: () => {},
      }),
    },
  })
  // The real one opens the conversation and reports whether it took the draft.
  mock.module('./startChat.ts', {
    namedExports: {
      runStartChatWith: (ctx: StartChatCtx) => {
        started.push(ctx.newConversationRuntime)
        settings.push({
          defaultPermissionMode: ctx.defaultPermissionMode,
          newConversationSessionConfig: ctx.newConversationSessionConfig,
        })

        return ctx.newConversationRuntime?.status === 'active'
      },
    },
  })
  mock.module('./awaitListedAgent.ts', {
    namedExports: {
      awaitListedAgent: () => (listed ? listed() : Promise.resolve(null)),
    },
  })
  mock.module('../../../mexerica/bot-packages/package-readiness.ts', {
    namedExports: {
      verifyPackageRequirements: (teamId: string, source: { botId: string }) => {
        checkedPackages.push({ teamId, botId: source.botId })

        return packageReady ? Promise.resolve([]) : Promise.reject(new Error('Package unavailable'))
      },
    },
  })
  ;({ useTurnDispatch } = await import('./useTurnDispatch.ts'))
})

const active: Tab['runtimeState'] = {
  state: 'idle',
  schemaVersion: 2,
  actions: { send: true, cancel: false, steer: false, reply: true },
  label: 'Idle',
}
const busy: Tab['runtimeState'] = {
  state: 'active',
  schemaVersion: 2,
  actions: { send: true, cancel: true, steer: true, reply: false },
  label: 'Working',
}
// Takes nothing now and never will: a runtime too old to report its actions.
const mute: Tab['runtimeState'] = { state: 'idle', schemaVersion: 1, label: 'Out of date' }

const runtime = (starting: boolean): RuntimeInstance => ({
  id: 'local_1',
  provider: 'claude-code',
  label: 'This Mac',
  status: 'active',
  kind: 'local',
  createdAt: '',
  ...(starting ? { starting: true } : {}),
})

function panel(tab: Partial<Tab> = {}) {
  const tabs: Tab[] = [
    { id: 'open', sessionId: 'session-1', title: 'Open', messages: [], ...tab } as Tab,
  ]
  const acc = {
    activeId: 'open',
    credentialAccessRef: { current: new Map() },
    credentialOptions: undefined,
    defaultPermissionMode: 'auto',
    kubeContextRef: { current: null },
    lastCredentialSyncedRef: { current: new Map() },
    newConversationRuntime: null,
    newConversationSessionConfig: {},
    newConversationCredentialAccess: {},
    onOpenAgentSettings: undefined,
    sendableCredentialAccess: (access: unknown) => access,
    setActiveId: () => {},
    setBypassBySession: () => {},
    setTabs: () => {},
    stoppedRunIdsRef: { current: new Set() },
    syncTranscriptNow: () => {},
    tabsRef: { current: tabs },
    teamId: 'team-1',
    uploadingTabsRef: { current: new Set<string>() },
    urlRef: { current: undefined },
  } as unknown as Parameters<typeof useTurnDispatch>[0]

  return { acc, tabs }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

type Send = ReturnType<typeof useTurnDispatch>['sendInActive']
const sendAutomatically = (send: Send, confirmed: RuntimeInstance) =>
  send(
    'try automatic',
    [],
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    confirmed,
  )

test('automatic work starts on the confirmed computer with default permissions and model', () => {
  const { acc } = panel()
  const confirmed = runtime(false)

  acc.activeId = 'home'
  acc.newConversationRuntime = { ...confirmed, id: 'manual' }
  acc.defaultPermissionMode = 'bypass'
  acc.newConversationSessionConfig = { model: 'manual-model' }

  const { sendInActive } = useTurnDispatch(acc)

  assert.equal(sendAutomatically(sendInActive, confirmed), true)
  assert.equal(started.at(-1), confirmed)
  assert.deepEqual(settings.at(-1), {
    defaultPermissionMode: 'auto',
    newConversationSessionConfig: {},
  })
  assert.equal(acc.newConversationRuntime.id, 'manual')
})

test('automatic does not skip package requirements on the main project folder', async () => {
  const { startNextTaskIn } = await import('../../../lib/taskProjects.ts')
  const { acc } = panel()
  const confirmed = runtime(false)

  acc.activeId = 'home'
  checkedPackages.length = 0
  startNextTaskIn('team-1', '/project', 'Project', 'project', undefined, {
    mode: 'folder',
    packageSource: { botId: 'bot', packageId: 'package', revision: 1 },
  })
  try {
    const before = started.length
    const { sendInActive } = useTurnDispatch(acc)

    packageReady = false
    assert.equal(await sendAutomatically(sendInActive, confirmed), false)
    assert.equal(started.length, before)
    packageReady = true
    assert.equal(await sendAutomatically(sendInActive, confirmed), true)
    assert.equal(started.at(-1), confirmed)
    assert.deepEqual(checkedPackages, [
      { teamId: 'team-1', botId: 'bot' },
      { teamId: 'team-1', botId: 'bot' },
    ])
  } finally {
    packageReady = true
    startNextTaskIn('team-1', null)
  }
})

test('idle: a send the runtime takes is dispatched and accepted', () => {
  sent.length = 0
  const { acc } = panel({ runtimeState: active })

  assert.equal(useTurnDispatch(acc).sendInActive('ship it', []), true)
  assert.deepEqual(sent, [{ tabId: 'open', text: 'ship it', filePaths: [] }])
})

test('offline: a message and its files stay on this device, a card answer does not', async () => {
  sent.length = 0
  kept.length = 0
  offline = true
  try {
    const { acc } = panel({ runtimeState: busy, runtimeId: 'r1' })
    const { sendInActive } = useTurnDispatch(acc)

    assert.equal(await sendInActive('for later', ['/a.pdf']), true)
    assert.equal(kept.length, 1)
    assert.equal(kept[0]?.sessionId, 'session-1')
    assert.deepEqual(kept[0]?.filePaths, ['/a.pdf'])
    assert.equal(kept[0]?.request.runtimeId, 'r1')
    assert.deepEqual(sent, [])
    void sendInActive('yes', [], undefined, 'question-7')
    assert.equal(kept.length, 1)
  } finally {
    offline = false
  }
})

test('busy: a send into the running turn goes to the queue strip and is accepted', () => {
  sent.length = 0
  const { acc } = panel({ runtimeState: busy })

  assert.equal(useTurnDispatch(acc).sendInActive('use the other branch instead', []), true)
  assert.deepEqual(sent, [{ tabId: 'open', text: 'use the other branch instead', filePaths: [] }])
})

test('busy without a session: the steer is refused, not dropped, and the draft stays', () => {
  sent.length = 0
  toasts.length = 0
  const { acc } = panel({ runtimeState: busy, sessionId: '' })

  assert.equal(useTurnDispatch(acc).sendInActive('steer nowhere', []), false)
  assert.deepEqual(sent, [])
  assert.deepEqual(toasts, [
    { title: "The AI isn't ready yet", detail: 'Your message was not sent. Send it again.' },
  ])
})

test('a read-only conversation trades nothing, so it is refused', () => {
  sent.length = 0
  const { acc } = panel({ runtimeState: active, readOnly: true })

  assert.equal(useTurnDispatch(acc).sendInActive('let me in', []), false)
  assert.deepEqual(sent, [])
})

test('a runtime that takes nothing and never will refuses, and says why', () => {
  sent.length = 0
  toasts.length = 0
  const { acc } = panel({ runtimeState: mute })

  assert.equal(useTurnDispatch(acc).sendInActive('are you there', []), false)
  assert.deepEqual(sent, [])
  // The label an out-of-date runtime reports for itself (runtimeExecution.ts).
  assert.deepEqual(toasts, [
    { title: 'AI status unavailable — AI update required', detail: undefined },
  ])
})

test('a file send waits for the upload already in flight on that tab', () => {
  sent.length = 0
  toasts.length = 0
  const { acc } = panel({ runtimeState: active })

  acc.uploadingTabsRef.current.add('open')
  assert.equal(useTurnDispatch(acc).sendInActive('with a log', ['/Users/me/a.log']), false)
  assert.deepEqual(sent, [])
  assert.deepEqual(toasts, [{ title: 'Attachment upload is still in progress', detail: undefined }])
})

test('the first message opens a conversation, or is refused with no runtime', () => {
  sent.length = 0
  const { acc } = panel()

  acc.activeId = 'home'
  acc.newConversationRuntime = runtime(false)
  assert.equal(useTurnDispatch(acc).sendInActive('first words', []), true)

  acc.newConversationRuntime = null
  assert.equal(useTurnDispatch(acc).sendInActive('keep this', []), false)
})

test('a first send on a starting local runtime is held and accepted', async () => {
  sent.length = 0
  started.length = 0
  const { acc } = panel()
  const hold = Promise.withResolvers<RuntimeInstance | null>()

  acc.activeId = 'home'
  acc.newConversationRuntime = runtime(true)
  listed = () => hold.promise

  // Held: the send owns the draft now; the conversation opens when the runtime
  // is listed.
  assert.equal(useTurnDispatch(acc).sendInActive('are you up yet', []), true)
  hold.resolve(runtime(false))
  await settle()
  assert.deepEqual(started, [runtime(false)])
  listed = null
})

test('a starting runtime that never lists still reports the send held, then toasts', async () => {
  sent.length = 0
  toasts.length = 0
  const { acc } = panel()

  acc.activeId = 'home'
  acc.newConversationRuntime = runtime(true)
  listed = () => Promise.resolve(null)

  assert.equal(useTurnDispatch(acc).sendInActive('hello?', []), true)
  await settle()
  assert.deepEqual(toasts, [
    {
      title: 'The local AI is still starting',
      detail: 'Try again in a moment, or check this computer’s AI in Settings → Computers.',
    },
  ])
  listed = null
})

test('a prepared worktree holds the first send and preserves the project intent on failure', async () => {
  const { startNextTaskIn, nextTaskIntent } = await import('../../../lib/taskProjects.ts')
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const win = { api: {} as Record<string, unknown> }

  Object.defineProperty(globalThis, 'window', { configurable: true, value: win })
  const prep = Promise.withResolvers<never>()
  const { acc } = panel()

  acc.activeId = 'home'
  acc.newConversationRuntime = runtime(false)
  const { sendInActive } = useTurnDispatch(acc)

  startNextTaskIn('team-1', '/project', undefined, 'team-project', 'group', {
    mode: 'worktree',
    branchSlug: 'fix',
  })
  win.api.projectWorkspace = (channel: string) =>
    channel === 'project-workspaces:project' ? Promise.resolve({ id: 'grant' }) : prep.promise
  const before = started.length

  try {
    const first = sendInActive('first', ['/project/attachment.txt'])

    assert.ok(first instanceof Promise)
    assert.equal(sendInActive('duplicate'), false)
    assert.equal(started.length, before)
    await settle()
    prep.reject(new Error('Could not create'))
    assert.equal(await first, false)
    assert.equal(started.length, before)
    assert.equal(nextTaskIntent('team-1')?.projectId, 'team-project')
    assert.equal(nextTaskIntent('team-1')?.workspace?.mode, 'worktree')
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    startNextTaskIn('team-1', null)
  }
})
