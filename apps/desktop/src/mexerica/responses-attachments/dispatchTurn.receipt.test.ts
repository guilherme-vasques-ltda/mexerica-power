// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { before, beforeEach, mock, test } from 'node:test'

import type { DispatchTurnCtx } from '../../components/agent/panel/dispatchTurn.ts'
import type { Message, Tab } from '../../components/agent/panel/model'
import type { WindowAgentApi } from '../../api/window-agent'

type StartArgs = Parameters<WindowAgentApi['agentStart']>[0]

const panel = '../../components/agent/panel'
const starts: StartArgs[] = []
const turnPaths: string[][] = []
const prepared: string[][] = []
const remembered: unknown[] = []
const queued: { filePaths: string[] }[] = []
const meta = { version: 1 as const, receipt: 'rcpt', turnId: 'turn-1' }

let runDispatchTurn: typeof import('../../components/agent/panel/dispatchTurn.ts').runDispatchTurn
let handoff: typeof import('./handoff.ts')

before(async () => {
  mock.module('../../activeCanvas.ts', { namedExports: { canvasAtSend: () => {} } })
  mock.module('../../lib/analytics.ts', {
    namedExports: { track: () => {}, trackError: () => {} },
  })
  mock.module('../../components/ui/toast.ts', {
    namedExports: { toast: { apiError: () => {}, error: () => {}, info: () => {} } },
  })
  mock.module(`${panel}/attachments.ts`, {
    namedExports: {
      makeAttachmentTurn: (text: string, paths: string[]) => {
        turnPaths.push(paths)

        return {
          messageId: text,
          buildUserMsg: (part?: unknown): Message =>
            ({
              id: text,
              role: 'user',
              parts: part ? [part] : [{ type: 'text', text }],
            }) as Message,
        }
      },
    },
  })
  mock.module(`${panel}/prepareAttachmentTurn.ts`, {
    namedExports: {
      prepareAttachmentTurn: (...args: unknown[]) => {
        prepared.push(args[4] as string[])

        return Promise.resolve({
          attachmentScope: 'scope-1',
          uploadPart: { type: 'data-transfer-upload' },
        })
      },
    },
  })
  mock.module(`${panel}/clientTools.ts`, {
    namedExports: {
      finalizeIncompleteTools: (messages: Message[]) => messages,
      supersedePendingApprovals: (messages: Message[]) => messages,
    },
  })
  mock.module(`${panel}/queuedAutoSend.ts`, {
    namedExports: {
      rememberDispatchedDraft: (_id: string, draft: unknown) => remembered.push(draft),
      rememberSideSend: () => {},
      showQueued: (tab: unknown, draft: { filePaths: string[] }) => {
        queued.push(draft)

        return tab
      },
      failQueued: (tab: unknown) => tab,
    },
  })
  mock.module(`${panel}/stall.ts`, {
    namedExports: { INTERRUPTED_TOOL_MESSAGE: 'interrupted', newAgentStreamId: randomUUID },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: () => {},
      api: {
        agentSyncConversationTranscript: () => Promise.resolve(),
        agentStart: (args: StartArgs) => {
          starts.push(args)

          return Promise.resolve()
        },
      },
    },
  })
  ;({ runDispatchTurn } = await import('../../components/agent/panel/dispatchTurn.ts'))
  handoff = await import('./handoff.ts')
})

beforeEach(() => {
  for (const list of [starts, turnPaths, prepared, remembered, queued]) list.length = 0
  handoff.disarmResponsesAttachments()
})

function context(tab: Partial<Tab> = {}) {
  let tabs = [{ id: 'tab', sessionId: 'conv-1', title: 'Chat', messages: [], ...tab } as Tab]
  const ctx = {
    currentUser: null,
    credentialAccessRef: { current: new Map() },
    kubeContextRef: { current: null },
    sendableCredentialAccess: (access: unknown) => access,
    setTabs: (update: Tab[] | ((prev: Tab[]) => Tab[])) => {
      tabs = typeof update === 'function' ? update(tabs) : update
    },
    stoppedRunIdsRef: { current: new Set() },
    syncTranscriptNow: () => {},
    tabsRef: {
      get current() {
        return tabs
      },
    },
    teamId: 'team',
    uploadingTabsRef: { current: new Set() },
    urlRef: { current: undefined },
  } as unknown as DispatchTurnCtx

  return ctx
}

async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

const files = ['/x/contrato.pdf', '/x/reuniao.wav']

test('a turn with a receipt sends only its text and the receipt: no upload, scope or replay', async () => {
  handoff.armResponsesAttachments('conv-1', files, meta, { p: 'contrato.pdf' })
  await runDispatchTurn(context(), 'tab', 'resuma', files)
  await settle()

  assert.deepEqual(prepared, [])
  assert.deepEqual(turnPaths, [[]])
  assert.deepEqual(remembered, [])
  assert.equal(starts.length, 1)
  assert.deepEqual(starts[0].responsesAttachments, meta)
  assert.equal(starts[0].attachmentScope, undefined)
  assert.deepEqual(starts[0].messages.at(-1)?.parts, [{ type: 'text', text: 'resuma' }])
})

test('a send behind a running turn with a receipt queues only its text', async () => {
  handoff.armResponsesAttachments('conv-1', files, meta, {})
  await runDispatchTurn(context({ streaming: true, streamId: 'running' }), 'tab', 'e isto?', files)
  await settle()

  assert.deepEqual(prepared, [])
  assert.deepEqual(
    queued.map((draft) => draft.filePaths),
    [[]],
  )
  assert.deepEqual(starts[0].responsesAttachments, meta)
  assert.equal(starts[0].attachmentScope, undefined)
})

test('without a receipt for these files the old upload runs and no receipt goes', async () => {
  handoff.armResponsesAttachments('conv-1', ['/x/outro.pdf'], meta, {})
  await runDispatchTurn(context(), 'tab', 'resuma', files)
  await settle()

  assert.deepEqual(prepared, [files])
  assert.deepEqual(turnPaths, [files])
  assert.equal(remembered.length, 1)
  assert.equal(starts[0].responsesAttachments, undefined)
  assert.equal(starts[0].attachmentScope, 'scope-1')
  assert.notEqual(starts[0].messages.at(-1)?.parts[0]?.type, 'text')
})
