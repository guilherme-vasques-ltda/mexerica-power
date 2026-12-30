// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { before, mock, test } from 'node:test'

import { NO_QUEUE_CAPABILITIES } from '../../../mexerica/queue/contract.ts'
import { rememberQueueCapabilities } from '../../../mexerica/queue/queue-first.ts'
import { inboxCount } from '../../../views/inbox/inboxItems.ts'

import type { DispatchTurnCtx } from './dispatchTurn.ts'
import type { TransferUploadPart } from './parts'
import type { Message, Tab } from './model'
import type { AgentConversation } from '../../../api/agent-types'
import type { WindowAgentApi } from '../../../api/window-agent'

type SyncArgs = Parameters<WindowAgentApi['agentSyncConversationTranscript']>[0]
type StartArgs = Parameters<WindowAgentApi['agentStart']>[0]

let runDispatchTurn: typeof import('./dispatchTurn.ts').runDispatchTurn
let inbox: typeof import('../../../views/inbox/useInbox.ts')
const calls: (['sync', SyncArgs] | ['start', StartArgs])[] = []
let failImport = false
// The agent turn's start answers in its own time, or fails.
let startGate: Promise<void> = Promise.resolve()
// Holds the import open until a test lets it finish.
let importGate: Promise<void> | null = null
const toasts: string[] = []
let legacyApprovalUpdates = 0
let streamEvent: ((value: { streamId: string; event: unknown }) => void) | undefined

before(async () => {
  mock.module('../../../activeCanvas.ts', {
    namedExports: { canvasAtSend: () => {} },
  })
  mock.module('../../../lib/analytics.ts', {
    namedExports: { track: () => {}, trackError: () => {} },
  })
  mock.module('../../ui/toast.ts', {
    namedExports: {
      toast: {
        apiError: (title: string) => toasts.push(title),
        error: () => {},
        info: (title: string) => toasts.push(title),
      },
    },
  })
  mock.module('./attachments.ts', {
    namedExports: {
      makeAttachmentTurn: (
        text: string,
        _paths: string[],
        _team: string,
        options?: { draftMessageId?: string },
      ) => ({
        messageId: options?.draftMessageId ?? text,
        optimisticPart: () => null,
        buildUserMsg: (part?: TransferUploadPart): Message => ({
          id: options?.draftMessageId ?? text,
          role: 'user',
          parts: part ? [part] : [{ type: 'text', text }],
        }),
        runUpload: () => Promise.resolve(null),
      }),
    },
  })
  mock.module('./clientTools.ts', {
    namedExports: {
      finalizeIncompleteTools: (messages: Message[]) => messages,
      supersedePendingApprovals: (messages: Message[]) => {
        legacyApprovalUpdates++

        return messages
      },
    },
  })
  mock.module('./queuedAutoSend.ts', {
    namedExports: {
      rememberDispatchedDraft: () => {},
      rememberSideSend: () => {},
      showQueued: (tab: unknown) => tab,
      failQueued: (tab: unknown) => tab,
    },
  })
  mock.module('./stall.ts', {
    namedExports: { INTERRUPTED_TOOL_MESSAGE: 'interrupted', newAgentStreamId: randomUUID },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      // i18n subscribes to locale changes in other windows on import.
      addEventListener: () => {},
      api: {
        agentSyncConversationTranscript: (args: SyncArgs) => {
          calls.push(['sync', args])

          return (importGate ?? Promise.resolve()).then(() => {
            if (failImport) throw new Error('import failed')
          })
        },
        onAgentEvent: (listener: NonNullable<typeof streamEvent>) => {
          streamEvent = listener

          return () => {
            streamEvent = undefined
          }
        },
        agentStart: (args: StartArgs) => {
          calls.push(['start', args])

          return startGate
        },
      },
    },
  })
  ;({ runDispatchTurn } = await import('./dispatchTurn.ts'))
  inbox = await import('../../../views/inbox/useInbox.ts')
})

// The listing the badge last read, and the count it shows with this device's answers.
let listing: AgentConversation[] = []
const publish = (conversations: AgentConversation[]) => {
  listing = conversations
  inbox.settleAnswers(conversations)
}
const count = () => inboxCount(listing, inbox.answeredOnDevice())

const history: Message[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'first' }] },
  { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'reply' }] },
]

function context(tab: Partial<Tab>) {
  let tabs = [{ id: 'tab', sessionId: 'fork', title: 'Fork', messages: history, ...tab } as Tab]
  const synced: Tab[] = []
  const ctx = {
    currentUser: null,
    credentialAccessRef: { current: new Map() },
    kubeContextRef: { current: null },
    sendableCredentialAccess: (access: unknown) => access,
    setTabs: (update: Tab[] | ((prev: Tab[]) => Tab[])) => {
      tabs = typeof update === 'function' ? update(tabs) : update
    },
    stoppedRunIdsRef: { current: new Set() },
    syncTranscriptNow: (next: Tab) => {
      synced.push(next)
    },
    tabsRef: {
      get current() {
        return tabs
      },
    },
    teamId: 'team',
    uploadingTabsRef: { current: new Set() },
    urlRef: { current: undefined },
  } as unknown as DispatchTurnCtx

  return { ctx, synced, tabs: () => tabs }
}

async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

test("a fork's first send stores the copied turns as an import before starting", async () => {
  calls.length = 0
  failImport = false
  const state = context({ unsaved: true })

  await runDispatchTurn(state.ctx, 'tab', 'follow-up', [])
  await settle()

  // A regular sync would race the import and store the new message unattributed.
  assert.equal(state.synced.length, 0)

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync', 'start'],
  )
  const [, sync] = calls[0] as ['sync', SyncArgs]

  assert.equal(sync.import, true)
  assert.equal(sync.sessionId, 'fork')
  assert.deepEqual(
    sync.messages.map((m) => m.id),
    ['u1', 'a1'],
  )
  assert.deepEqual(
    (calls[1][1] as StartArgs).messages.map((m) => m.id),
    ['u1', 'a1', 'follow-up'],
  )
})

test('a saved chat sends without an import', async () => {
  calls.length = 0
  failImport = false
  const state = context({ unsaved: false })

  await runDispatchTurn(state.ctx, 'tab', 'follow-up', [])
  await settle()

  assert.equal(state.synced.length, 1)

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['start'],
  )
  assert.equal((calls[0][1] as StartArgs).decisionReplyTo, undefined)
})

test('a confirmed Skyberga crop reaches only a saved, writable conversation as one ready attachment', async () => {
  calls.length = 0
  const part: TransferUploadPart = {
    type: 'transfer-upload',
    status: 'ready',
    groupId: '0123456789abcdef01234567',
    files: [{ fileName: 'Skyberga.png', size: 128, status: 'ready' }],
  }
  let accepted = 0
  const confirmedCrop = {
    chat: 'fork',
    part,
    accepted: () => {
      accepted++
    },
  }

  for (const tab of [
    { sessionId: 'other' },
    { foreign: true },
    { readOnly: true },
    { streaming: true },
    { unsaved: true },
    {},
  ]) {
    const { ctx } = context(tab)

    await runDispatchTurn({ ...ctx, confirmedCrop }, 'tab', '', [])
  }
  assert.equal(accepted, 1)
  assert.equal(calls.length, 1)
  const turn = calls[0][1] as StartArgs

  assert.equal(turn.sessionId, 'fork')
  assert.deepEqual(turn.messages.at(-1)?.parts, [{ type: 'data-attachment', data: part }])
})

test('only an ordinary send, to a server that takes it once, may be kept by this device', async () => {
  const kept = async (tab: Partial<Tab>, more: Partial<DispatchTurnCtx> = {}) => {
    calls.length = 0
    const state = context({ unsaved: false, agentRuntime: 'codex', ...tab })

    await runDispatchTurn({ ...state.ctx, ...more }, 'tab', 'hello', [])
    await settle()

    return (calls.find(([kind]) => kind === 'start')?.[1] as StartArgs).keepUnsent
  }

  assert.equal(await kept({}), undefined, 'an older server never announced it')
  rememberQueueCapabilities({ ...NO_QUEUE_CAPABILITIES, offlineSend: true })
  try {
    assert.equal(await kept({}), 'turn')
    assert.equal(await kept({}, { decisionReplyTo: 'question-7' }), undefined)
    assert.equal(await kept({ agentRuntime: undefined }), undefined)
    assert.equal(await kept({ foreign: true }), undefined)
  } finally {
    rememberQueueCapabilities(NO_QUEUE_CAPABILITIES)
  }
})

test('an explicit answer carries the question id to the agent turn', async () => {
  calls.length = 0
  failImport = false
  const state = context({ unsaved: false })

  state.ctx.decisionReplyTo = 'question-7'
  await runDispatchTurn(state.ctx, 'tab', 'use the existing component', [])
  await settle()

  assert.equal((calls[0][1] as StartArgs).decisionReplyTo, 'question-7')
  assert.equal((calls[0][1] as StartArgs).sessionId, 'fork')
})

test('an answer leaves the Inbox badge as it is sent, and comes back if the send fails', async () => {
  const request = { id: 'q', category: 'approval', question: '?', askedAt: '', status: 'open' }
  const waiting = {
    sessionId: 'fork',
    isOwner: true,
    inputRequests: [request],
  } as AgentConversation

  // The failing send first, so later tests start with a gate that opens.
  for (const fails of [true, false]) {
    const gate = Promise.withResolvers<undefined>()

    startGate = gate.promise
    publish([waiting])
    const state = context({ unsaved: false })

    state.ctx.decisionReplyTo = 'q'
    await runDispatchTurn(state.ctx, 'tab', 'Started the download', [])
    await settle()
    assert.equal(count(), 0, 'gone before the server answers')
    if (fails) gate.reject(new Error('offline'))
    else gate.resolve(undefined)
    await settle()
    assert.equal(count(), fails ? 1 : 0)
    publish([waiting])
    assert.equal(count(), fails ? 1 : 0, 'a listing from before the answer')
  }
})

test('an answer to a busy agent leaves the badge at once, without a toast', async () => {
  const request = {
    id: 'busy-q',
    category: 'preference',
    question: '?',
    askedAt: '',
    status: 'open',
  }

  toasts.length = 0
  startGate = Promise.resolve()
  publish([{ sessionId: 'fork', isOwner: true, inputRequests: [request] } as AgentConversation])
  const state = context({
    unsaved: false,
    runtimeState: { state: 'active', schemaVersion: 2, actions: { send: true, steer: true } },
  } as Partial<Tab>)

  state.ctx.decisionReplyTo = 'busy-q'
  await runDispatchTurn(state.ctx, 'tab', 'Keep it public', [])
  await settle()
  assert.equal(count(), 0)
  assert.deepEqual(toasts, [])
  // The server holds the question for the queued answer, so its listing agrees.
  publish([{ sessionId: 'fork' } as AgentConversation])
  assert.equal(count(), 0)
})

test('composer sends leave server-managed approvals for the server to close', async () => {
  const before = legacyApprovalUpdates

  startGate = Promise.resolve()
  await runDispatchTurn(context({ claudeCodeRuntimeAttached: true }).ctx, 'tab', 'Attached', [])
  await runDispatchTurn(
    context({ runtimeState: { state: 'active', schemaVersion: 2 } }).ctx,
    'tab',
    'Runtime v2',
    [],
  )
  assert.equal(legacyApprovalUpdates, before)

  await runDispatchTurn(context({}).ctx, 'tab', 'Legacy', [])
  assert.equal(legacyApprovalUpdates, before + 1)
})

test('a failed import does not start the turn and surfaces the error', async () => {
  calls.length = 0
  failImport = true
  const state = context({ unsaved: true })

  await runDispatchTurn(state.ctx, 'tab', 'follow-up', [])
  await settle()

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync'],
  )
  assert.equal(state.tabs()[0].streaming, false)
  assert.equal(state.tabs()[0].error, 'import failed')
  // Still a fork the server hasn't stored, so the next send imports again.
  assert.equal(state.tabs()[0].unsaved, true)

  failImport = false
  await runDispatchTurn(state.ctx, 'tab', 'again', [])
  await settle()

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync', 'sync', 'start'],
  )
  assert.equal(state.tabs()[0].unsaved, false)
})

test("a send during a fork's import goes after its first turn, without a second import", async () => {
  calls.length = 0
  failImport = false
  let finishImport = () => {}

  importGate = new Promise((resolve) => {
    finishImport = () => resolve()
  })
  const state = context({ unsaved: true })

  await runDispatchTurn(state.ctx, 'tab', 'first prompt', [])
  await runDispatchTurn(state.ctx, 'tab', 'second prompt', [])
  await settle()
  // One import, and nothing starts before it lands.
  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync'],
  )

  finishImport()
  importGate = null
  await settle()
  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync', 'start', 'start'],
  )
  // The first prompt gets its own turn first; the second follows it, never as history.
  assert.deepEqual(
    calls.slice(1).map(([, args]) => (args as StartArgs).messages.map((m) => m.id)),
    [
      ['u1', 'a1', 'first prompt'],
      ['u1', 'a1', 'first prompt', 'second prompt'],
    ],
  )
})

test("a send during a fork's failed import is not sent with the first prompt as history", async () => {
  calls.length = 0
  failImport = true
  let finishImport = () => {}

  importGate = new Promise((resolve) => {
    finishImport = () => resolve()
  })
  const state = context({ unsaved: true })

  await runDispatchTurn(state.ctx, 'tab', 'first prompt', [])
  await runDispatchTurn(state.ctx, 'tab', 'second prompt', [])
  finishImport()
  importGate = null
  await settle()

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync'],
  )
  assert.equal(state.tabs()[0].error, 'import failed')
  assert.equal(state.tabs()[0].unsaved, true)
})

test('retrying an unstored first send for Hold preserves model config and uses team-scoped uploads', async () => {
  calls.length = 0
  const uploaded: { sessionId?: string; teamId: string; scope: string; path: string }[] = []
  const api = window.api as Record<string, unknown>
  const previous = {
    mexericaAttachmentScope: api.mexericaAttachmentScope,
    mexericaUploadAttachment: api.mexericaUploadAttachment,
    mexericaCancelAttachment: api.mexericaCancelAttachment,
    onMexericaAttachmentProgress: api.onMexericaAttachmentProgress,
  }

  api.mexericaAttachmentScope = async () => 'scope-1'
  api.mexericaCancelAttachment = async () => {}
  api.onMexericaAttachmentProgress = () => () => {}
  api.mexericaUploadAttachment = async (req: {
    sessionId?: string
    teamId: string
    scope: string
    path: string
  }) => {
    uploaded.push({
      sessionId: req.sessionId,
      teamId: req.teamId,
      scope: req.scope,
      path: req.path,
    })

    return {
      groupId: 'group-hold-1',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      files: [{ fileName: 'relatorio.pdf', size: 12, status: 'ready' }],
    }
  }

  try {
    const textTab = context({
      id: 'hold-text-tab',
      sessionId: 'unopened-text',
      stored: false,
      messages: [],
      runtimeId: 'instance-codex',
      heldInitialSessionConfig: { model: 'gpt-6.1', effort: 'high' },
    })

    await runDispatchTurn(
      { ...textTab.ctx, completeWait: () => {} },
      'hold-text-tab',
      'Segurar texto',
      [],
    )
    await settle()

    const [, textStart] = calls.at(-1) as ['start', StartArgs]

    assert.deepEqual(textStart.initialSessionConfig, { model: 'gpt-6.1', effort: 'high' })
    assert.ok(textStart.computerWait?.intentId)

    const attTab = context({
      id: 'hold-att-tab',
      sessionId: 'unopened-att',
      stored: false,
      messages: [],
      runtimeId: 'instance-codex',
      heldInitialSessionConfig: { model: 'gpt-6.1', effort: 'medium' },
    })

    await runDispatchTurn(
      {
        ...attTab.ctx,
        currentUser: {
          id: 'user-1',
          name: 'Ana',
          username: 'ana',
          email: 'ana@example.com',
        } as DispatchTurnCtx['currentUser'],
        completeWait: () => {},
      },
      'hold-att-tab',
      'Segurar anexo',
      ['/fixtures/relatorio.pdf'],
    )
    await settle()

    assert.equal(uploaded.length, 1)
    assert.equal(uploaded[0]?.sessionId, undefined)
    assert.equal(uploaded[0]?.teamId, 'team')

    const [, attStart] = calls.at(-1) as ['start', StartArgs]

    assert.equal(attStart.attachmentScope, 'scope-1')
    assert.deepEqual(attStart.initialSessionConfig, { model: 'gpt-6.1', effort: 'medium' })
    assert.ok(attStart.computerWait?.intentId)

    // "Try sending normally" on an unstored offer keeps initialSessionConfig too; a queued follow-up does not.
    const normalTab = context({
      id: 'normal-retry-tab',
      sessionId: 'unopened-normal',
      stored: false,
      messages: [],
      runtimeId: 'instance-codex',
      heldInitialSessionConfig: { model: 'gpt-6.1', effort: 'high' },
    })

    await runDispatchTurn(normalTab.ctx, 'normal-retry-tab', 'Tentar normalmente', [])
    await settle()

    const [, normalStart] = calls.at(-1) as ['start', StartArgs]

    assert.deepEqual(normalStart.initialSessionConfig, { model: 'gpt-6.1', effort: 'high' })
    assert.equal(normalStart.computerWait?.mode, undefined)

    await runDispatchTurn(normalTab.ctx, 'normal-retry-tab', 'Segunda na fila', [])
    await settle()

    const [, secondStart] = calls.at(-1) as ['start', StartArgs]

    assert.equal(secondStart.initialSessionConfig, undefined)
  } finally {
    Object.assign(api, previous)
  }
})

test('runDispatchTurn calls onSendFailed when aborted at early validation guards', async () => {
  calls.length = 0
  let failures = 0
  let cropAccepted = 0
  const readOnlyTab = context({
    id: 'ro-tab',
    sessionId: 'ro-sess',
    messages: [],
    readOnly: true,
  })
  const writableTab = context({
    id: 'ok-tab',
    sessionId: 'ok-sess',
    messages: [],
    unsaved: false,
    agentRuntime: 'codex',
  })

  await runDispatchTurn(
    {
      ...readOnlyTab.ctx,
      onSendFailed: () => {
        failures++
      },
    },
    'ro-tab',
    'Blocked message',
    [],
  )
  assert.equal(failures, 1)

  await runDispatchTurn(
    {
      ...readOnlyTab.ctx,
      teamId: null,
      onSendFailed: () => {
        failures++
      },
    },
    'ro-tab',
    'With file',
    ['/fixtures/a.txt'],
  )
  assert.equal(failures, 2)

  await runDispatchTurn(
    {
      ...writableTab.ctx,
      confirmedCrop: {
        chat: 'wrong-sess',
        part: { type: 'transfer-upload', status: 'ready', groupId: 'g1', files: [] },
        accepted: () => {
          cropAccepted++
        },
      },
      onSendFailed: () => {
        failures++
      },
    },
    'ok-tab',
    'Mismatched crop',
    [],
  )
  assert.equal(failures, 3)
  assert.equal(cropAccepted, 0)

  // Control: an ordinary send proceeds cleanly without calling onSendFailed.
  await runDispatchTurn(
    {
      ...writableTab.ctx,
      onSendFailed: () => {
        failures++
      },
    },
    'ok-tab',
    'Ordinary send',
    [],
  )
  await settle()
  assert.equal(failures, 3)
  assert.equal(calls.length, 1)
})

test('a required review clears its draft only after the server durably accepts it', async () => {
  const { ctx, tabs, synced } = context({ berga: true })
  const outcomes: boolean[] = []
  const pick = { model: 'reviewer-b', runtimeId: 'computer-b', required: true as const }

  calls.length = 0
  ctx.completeReview = (accepted) => outcomes.push(accepted)
  await runDispatchTurn(ctx, 'tab', 'Review this', [], undefined, undefined, pick)
  const start = calls.find(([kind]) => kind === 'start')?.[1] as StartArgs

  assert.equal(start.requiredReview, true)
  assert.equal(synced.length, 0)
  streamEvent?.({
    streamId: start.streamId,
    event: { type: 'sse', data: { type: 'atlas-turn-start' } },
  })
  streamEvent?.({
    streamId: start.streamId,
    event: { type: 'sse', data: { type: 'phase', phase: 'saving-turn' } },
  })
  await Promise.resolve()
  assert.deepEqual(outcomes, [])
  streamEvent?.({
    streamId: start.streamId,
    event: { type: 'sse', data: { type: 'atlas-review-accepted' } },
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(outcomes, [true])
  assert.equal(tabs()[0]?.messages.at(-1)?.id, 'Review this')
})

test('an admission refusal preserves a required review for editing', async () => {
  const { ctx, tabs } = context({ berga: true })
  const outcomes: boolean[] = []

  calls.length = 0
  ctx.completeReview = (accepted) => outcomes.push(accepted)
  await runDispatchTurn(ctx, 'tab', 'Review again', [], undefined, undefined, {
    model: 'reviewer-b',
    runtimeId: 'computer-b',
    required: true,
  })
  const start = calls.find(([kind]) => kind === 'start')?.[1] as StartArgs

  streamEvent?.({
    streamId: start.streamId,
    event: { type: 'error', error: 'Agent chat request failed (404)' },
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(outcomes, [false])
  assert.deepEqual(tabs()[0]?.messages, history)
})
