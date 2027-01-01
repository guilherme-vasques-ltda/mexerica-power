// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import { AGENT_PROVIDERS } from '../../../types/runtime.ts'

import type { WindowAgentApi } from '../../../api/window-agent'
import type { AgentProvider } from '../../../types/runtime.ts'
import type { Message, Tab } from './model'
import type { TransferUploadPart } from './parts'
import type { StartChatCtx } from './startChat.ts'

// What the device was asked to keep, and whether it has a connection.
const kept: { sessionId: string; filePaths: string[]; request: Record<string, unknown> }[] = []
let offline = false
let runStartChatWith: typeof import('./startChat.ts').runStartChatWith
const requests: Parameters<WindowAgentApi['agentStart']>[0][] = []

before(async () => {
  // Keep renderer/platform services outside this dispatch test. The actual
  // start flow owns the draft, transcript sync, and deferred upload closure.
  mock.module('../../../activeCanvas.ts', {
    namedExports: { canvasAtSend: () => {} },
  })
  mock.module('../../../lib/analytics.ts', {
    namedExports: { track: () => {}, trackError: () => {} },
  })
  mock.module('../../ui/toast.ts', {
    namedExports: { toast: { apiError: () => {}, error: () => {} } },
  })
  mock.module('../../../mexerica/files/keep-send.ts', {
    namedExports: {
      keepsNow: () => offline,
      keepSend: async (
        { sessionId }: { sessionId: string },
        _message: Message,
        filePaths: string[],
        request: Record<string, unknown>,
      ) => {
        kept.push({ sessionId, filePaths, request })

        return true
      },
    },
  })
  mock.module('./credentialAccess.ts', {
    namedExports: { credentialSelectionSignature: JSON.stringify },
  })
  mock.module('../../../lib/frontendErrorReporter.ts', {
    namedExports: { reportFrontendError: () => {} },
  })
  mock.module('../../../lib/ownedAgentStreams.ts', {
    namedExports: { markOwnedAgentStream: () => {} },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      // i18n subscribes to locale changes in other windows on import.
      addEventListener: () => {},
      api: {
        agentStart: (args: Parameters<WindowAgentApi['agentStart']>[0]) => {
          requests.push(args)

          return Promise.resolve()
        },
      },
    },
  })
  ;({ runStartChatWith } = await import('./startChat.ts'))
})

function context(runtime: AgentProvider) {
  let tabs: Tab[] = []
  const synced: Tab[] = []
  const ctx: StartChatCtx = {
    teamId: 'same-workspace',
    newConversationRuntime: {
      id: `instance-${runtime}`,
      provider: runtime,
      label: `${runtime} work`,
      status: 'active',
      kind: 'managed',
      createdAt: '',
    },
    newConversationSessionConfig: {},
    newConversationCredentialAccess: {} as StartChatCtx['newConversationCredentialAccess'],
    defaultPermissionMode: 'auto',
    credentialAccessRef: { current: new Map() },
    lastCredentialSyncedRef: { current: new Map() },
    uploadingTabsRef: { current: new Set() },
    kubeContextRef: { current: null },
    urlRef: { current: undefined },
    setActiveId: () => {},
    setBypassBySession: () => {},
    setTabs: (update) => {
      tabs = typeof update === 'function' ? update(tabs) : update
    },
    syncTranscriptNow: (tab) => {
      synced.push(tab)
    },
  }

  return { ctx, synced, tabs: () => tabs }
}

test('each new conversation sends its chosen runtime and stamps the first transcript', () => {
  requests.length = 0
  for (const runtime of AGENT_PROVIDERS) {
    const state = context(runtime)

    // Accepted: the conversation holds the message, so the composer is clear.
    assert.equal(runStartChatWith(state.ctx, 'hello'), true)
    assert.equal(state.tabs()[0].agentRuntime, runtime)
    assert.equal(state.tabs()[0].stored, false)
    assert.equal(state.tabs()[0].heldInitialSessionConfig, undefined)
    assert.equal(state.synced[0].agentRuntime, runtime)
    assert.equal(state.synced[0].runtimeId, `instance-${runtime}`)
    assert.equal(requests.at(-1)?.runtimeId, `instance-${runtime}`)
    assert.equal(requests.at(-1)?.agentRuntime, runtime)
    assert.equal(requests.at(-1)?.sessionId, state.synced[0].sessionId)
    assert.equal(requests.at(-1)?.initialSessionConfig, undefined)
  }
  assert.notEqual(requests[0].sessionId, requests[1].sessionId)
  assert.equal(requests[0].teamId, requests[1].teamId)
})

test('offline, the first message is kept with what creates its conversation, and none opens', async () => {
  requests.length = 0
  kept.length = 0
  offline = true
  try {
    const state = context('codex')

    assert.equal(await runStartChatWith(state.ctx, 'hello'), true)
    assert.equal(kept[0]?.request.runtimeId, 'instance-codex')
    assert.equal(kept[0]?.request.permissionMode, 'auto')
    assert.deepEqual(state.tabs(), [])
    assert.deepEqual(requests, [])
  } finally {
    offline = false
  }
})

test('a connection lost mid-file keeps the message and its files on this device', async () => {
  kept.length = 0
  const state = context('codex')
  const message: Message = {
    id: 'm1',
    role: 'user',
    parts: [{ type: 'transfer-upload', groupId: '', status: 'uploading', files: [] }],
  }

  runStartChatWith(state.ctx, 'big file', message, {
    messageId: 'm1',
    run: () => Promise.reject(new Error('Error invoking remote: mexerica_upload_offline')),
    filePaths: ['/big.mov'],
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(kept[0]?.filePaths, ['/big.mov'])
  assert.equal(kept[0]?.sessionId, state.tabs()[0]?.sessionId)
  assert.deepEqual(state.tabs()[0]?.messages, [])
})

test('an upload retains the runtime captured at send time even when the next draft changes', async () => {
  requests.length = 0
  const state = context('codex')
  const upload = Promise.withResolvers<TransferUploadPart>()

  // Accepted with the loading card: the chat owns the draft, the upload follows.
  assert.equal(
    runStartChatWith(state.ctx, 'inspect attachment', undefined, {
      messageId: 'upload',
      run: () => upload.promise,
    }),
    true,
  )
  assert.equal(requests.length, 0)
  assert.equal(state.synced[0].agentRuntime, 'codex')
  state.ctx.newConversationRuntime = {
    ...state.ctx.newConversationRuntime!,
    id: 'other-codex',
    label: 'Codex personal',
  }
  upload.resolve({
    type: 'transfer-upload',
    status: 'ready',
    files: [],
  } as unknown as TransferUploadPart)
  await upload.promise
  await Promise.resolve()
  assert.equal(requests[0].agentRuntime, 'codex')
  assert.equal(requests[0].runtimeId, 'instance-codex')
  assert.ok(state.synced.every((tab) => tab.agentRuntime === 'codex'))
  assert.equal(state.tabs()[0].agentRuntime, 'codex')
})

test('two conversations using Codex keep different runtime instance IDs', () => {
  requests.length = 0
  const work = context('codex')
  const personal = context('codex')

  personal.ctx.newConversationRuntime = {
    ...personal.ctx.newConversationRuntime!,
    id: 'codex-personal',
    label: 'Personal',
  }
  runStartChatWith(work.ctx, 'work')
  runStartChatWith(personal.ctx, 'personal')
  assert.equal(requests[0].agentRuntime, requests[1].agentRuntime)
  assert.notEqual(requests[0].runtimeId, requests[1].runtimeId)
})

test('an unavailable runtime does not create a conversation or send a prompt', () => {
  requests.length = 0
  const state = context('codex')

  state.ctx.newConversationRuntime = null
  // Refused: the draft is still the composer's to keep.
  assert.equal(runStartChatWith(state.ctx, 'keep this draft'), false)
  assert.equal(requests.length, 0)
  assert.equal(state.synced.length, 0)
  assert.equal(state.tabs().length, 0)
})

test('first prompt has sender attribution before the agent acknowledges it', () => {
  const state = context('codex')

  state.ctx.currentUser = {
    id: 'viewer',
    name: 'Yuan',
    username: 'yuan',
    email: 'yuan@example.com',
    avatarURL: 'https://lh3.googleusercontent.com/avatar',
  }
  runStartChatWith(state.ctx, 'hello')
  const message = state.tabs()[0]?.messages[0]

  assert.ok(message?.createdAt)

  assert.equal(message.metadata?.sender.id, 'viewer')
  assert.equal(message.metadata?.sender.displayName, 'Yuan')
  assert.equal(message.metadata?.sender.avatarURL, state.ctx.currentUser.avatarURL)
  assert.equal(message.metadata?.sentAt, new Date(message.createdAt).toISOString())
})

test('the first message carries the model settings picked before the session existed', () => {
  const state = context('codex')

  state.ctx.newConversationSessionConfig = { model: 'gpt-6.1', effort: 'high' }
  runStartChatWith(state.ctx, 'hello')
  assert.deepEqual(requests.at(-1)?.initialSessionConfig, { model: 'gpt-6.1', effort: 'high' })
  assert.equal(state.tabs()[0].stored, false)
  assert.deepEqual(state.tabs()[0].heldInitialSessionConfig, { model: 'gpt-6.1', effort: 'high' })
})

test('the first transcript and turn use the session reserved for the prepared worktree', () => {
  requests.length = 0
  const state = context('codex')
  const sessionId = crypto.randomUUID()
  const directory = '/worktrees/fix/apps/site'

  assert.equal(
    runStartChatWith(state.ctx, 'fix the site', undefined, undefined, {
      id: crypto.randomUUID(),
      sessionId,
      runtimeId: 'instance-codex',
      projectId: crypto.randomUUID(),
      projectKey: 'key',
      repositoryId: 'repo',
      sourceRoot: '/source/apps/site',
      relativeProjectPath: 'apps/site',
      worktreeRoot: '/worktrees/fix',
      workspacePath: directory,
      branch: 'mep/fix-a13f82c4',
      baseBranch: 'main',
      baseCommit: 'deadbeef',
      createdAt: 0,
      state: 'ready',
    }),
    true,
  )
  assert.equal(state.synced[0].sessionId, sessionId)
  assert.equal(requests[0]?.sessionId, sessionId)
  assert.deepEqual(requests[0]?.workspace, { kind: 'folder', path: directory })
})

test('deferred uploads remember attached file paths on the dispatched draft for offline offers', async () => {
  requests.length = 0
  const state = context('codex')
  const { dispatchedDraft } = await import('./queuedAutoSend.ts')
  const { offeredComputerWait } = await import('./computerWaitOffer.ts')
  const upload = Promise.withResolvers<TransferUploadPart>()
  const userMessage: Message = {
    id: 'msg-first-att',
    role: 'user',
    parts: [
      { type: 'text', text: 'Envie o relatorio' },
      { type: 'transfer-upload', groupId: '', status: 'uploading', files: [] },
    ],
  }

  runStartChatWith(state.ctx, 'Envie o relatorio', userMessage, {
    messageId: userMessage.id,
    filePaths: ['/fixtures/relatorio.pdf'],
    run: () => upload.promise,
  })
  upload.resolve({
    type: 'transfer-upload',
    groupId: 'group-1',
    status: 'ready',
    files: [{ fileName: 'relatorio.pdf', size: 12, status: 'ready' }],
  })
  await upload.promise
  await Promise.resolve()

  const streamId = requests[0]?.streamId

  assert.ok(streamId)
  const draft = dispatchedDraft(streamId)

  assert.equal(draft?.text, 'Envie o relatorio')
  assert.deepEqual(draft?.filePaths, ['/fixtures/relatorio.pdf'])
  const offered = offeredComputerWait(state.tabs()[0], draft, {
    offer: { reason: 'computer_offline', runtimeId: 'instance-codex', maxWaitSeconds: 86_400 },
  })

  assert.deepEqual(offered.computerWaitOffer?.filePaths, ['/fixtures/relatorio.pdf'])
})

test('offline refusal leaves both isolated requests in the project composer', async () => {
  const { startNextTaskIn, nextTaskIntent } = await import('../../../lib/taskProjects.ts')
  const state = context('codex')
  const team = state.ctx.teamId!
  const selection = { mode: 'worktree' as const, branchSlug: 'demo', alternative: 'Try B' }

  startNextTaskIn(team, '/project', undefined, 'project', 'group', selection)
  const intent = nextTaskIntent(team)

  offline = true
  try {
    const opened = runStartChatWith(state.ctx, 'Try A', undefined, undefined, {
      sessionId: 'first',
      workspacePath: '/copies/a',
      alternative: { sessionId: 'second', workspacePath: '/copies/b', prompt: 'Try B' },
    })

    assert.equal(opened, false)
    assert.equal(nextTaskIntent(team), intent)
    assert.deepEqual(state.tabs(), [])
  } finally {
    offline = false
    startNextTaskIn(team, null)
  }
})
