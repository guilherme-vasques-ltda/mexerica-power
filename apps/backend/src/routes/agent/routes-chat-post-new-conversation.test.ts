// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A new conversation is stored before its run is accepted: the app takes the
// run's first frame to mean the chat exists and reads it from then on (#2168).
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { config } from '@/config'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError, errorHandler } from '@/lib/errors'
import * as lifecycle from '@/lib/lifecycle'
import * as deliver from '@/mexerica/queue-delivery/deliver'
import * as skybergaStop from '@/mexerica/skyberga/steps-stop'
import { useDb } from '@/lib/test/doubles/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useAgentTranscript } from '@/lib/test/doubles/agent-transcript'
import { useAuthMiddleware } from '@/lib/test/doubles/auth-middleware'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useBoxInstaboxLimit } from '@/lib/test/doubles/box-instabox-limit'
import { useChatConversation } from '@/lib/test/doubles/chat-conversation'
import { useChatPreviewResume } from '@/lib/test/doubles/chat-preview-resume'
import { useChatPreviewTurn } from '@/lib/test/doubles/chat-preview-turn'
import { useChatSlackBound } from '@/lib/test/doubles/chat-slack-bound'
import { useChatValidate } from '@/lib/test/doubles/chat-validate'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { real, useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'
import { useSessionQueueSignIn } from '@/lib/test/doubles/session-queue-sign-in'
import { useSessionQueueTurn } from '@/lib/test/doubles/session-queue-turn'
import { useTeamScope } from '@/lib/test/doubles/team-scope'
import { real as frame, useTurnStartFrame } from '@/lib/test/doubles/turn-start-frame'

const USER = '64b5f1c2e4b0a1d2c3e4f5a6'
const order: string[] = []
const state = {
  conversation: null as unknown,
  teamId: 'team-1' as string | undefined,
  persistFails: false,
  staleTail: false,
  released: 0,
}

useDb({
  db: () => ({ collection: () => ({ findOne: async () => null, updateOne: async () => {} }) }),
})
useAuthMiddleware({
  requireAuth: async (
    c: { set: (k: string, v: unknown) => void; req: { header: (k: string) => string | undefined } },
    next: () => Promise<void>,
  ) => {
    c.set('userId', USER)
    if (c.req.header('x-test-run')) c.set('agentRun', true)
    if (c.req.header('x-test-app')) c.set('sessionId', 'app-session')
    await next()
  },
})
const bypassInits: boolean[] = []
let credentialLookups = 0

useCredentialOptions({
  getAgentCredentialOptions: () => {
    credentialLookups++

    return Promise.resolve(
      new Proxy({} as Awaited<ReturnType<typeof real.getAgentCredentialOptions>>, {
        get: () => [],
      }),
    )
  },
})

useAutoModeStore({
  initializeSessionBypass: (_sessionId, _userId, enabled) => {
    bypassInits.push(enabled)

    return Promise.resolve()
  },
})
useTeamScope({ resolveVerifiedTeamId: () => Promise.resolve(state.teamId) })
useChatConversation({ resolveChatConversation: () => Promise.resolve(state.conversation) })
useChatValidate({
  validateChatBody: () => {},
  acceptClientTail: (body) =>
    state.staleTail
      ? Promise.reject(
          new AppError(409, 'transcript_out_of_sync', 'Stored transcript has 1 messages'),
        )
      : Promise.resolve(body.messages),
})
useSessionQueueSignIn({ queueForSignIn: () => Promise.resolve(null) })
const installRuntime = useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () =>
    Promise.resolve({ runtime: 'claude-code', endpoint: { url: 'ws://runtime', authKey: 'k' } }),
})
const installRunStore = useAgentRunStore({})
const installAgentDb = useAgentDb({})
const installPresence = useAgentDevicePresence({})
const installDevices = useAgentDeviceStore({})
const installLimit = useBoxInstaboxLimit({})
const installPreviewResume = useChatPreviewResume({
  resolvePreviewWaitFromChat: () => Promise.resolve(null),
})
const installExecutionState = useSessionExecutionState({})
const installQueueTurn = useSessionQueueTurn({
  admitQueueableChat: () =>
    Promise.resolve({
      mode: 'run',
      release: () => {
        state.released++
      },
      item: undefined,
    }),
})

useChatSlackBound({
  // A later tick, so a client tail that fails meanwhile is not yet awaited.
  findSlackBoundThread: () => Bun.sleep(5).then(() => null),
  buildSlackBoundTurnPlan: () => Promise.resolve(null),
})
useTurnStartFrame({
  acceptAgentRun: (...args) => {
    order.push('accept')
    frame.acceptAgentRun(...args)
  },
})
const answeredCards: (string | undefined)[] = []

useChatPreviewTurn({
  runClaudeCodePreviewChatTurn: (args) => {
    order.push('prompt')
    answeredCards.push(args.decisionReplyTo)

    return Promise.resolve()
  },
})
const installTranscript = useAgentTranscript({})
let draining = false

await import('./routes-chat-post')
const { agent } = await import('./router')
const { appendAgentRunFrame, finishAgentRun } = await import('./run-frames')
const { agentRunKey, agentRuns, createAgentRun, registerAgentRun } = await import('./run-registry')

const app = new Hono().route('/agent', agent).onError(errorHandler)
const savedInstabox = config.box.instabox
const savedBackendUrl = config.agent.publicBackendUrl

const shuttingDown = spyOn(lifecycle, 'isShuttingDown').mockImplementation(() => draining)

afterAll(() => {
  shuttingDown.mockRestore()
})

afterEach(() => {
  config.box.instabox = savedInstabox
  config.agent.publicBackendUrl = savedBackendUrl
})

function post(
  id: string,
  messageId: unknown = 'm1',
  headers: Record<string, string> = {},
  parts: object[] = [{ type: 'text', text: 'hi' }],
) {
  return app.request('/agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      id,
      streamId: `stream-${id}`,
      teamId: 'team-1',
      messages: [{ id: messageId, role: 'user', parts }],
    }),
  })
}

async function settled(predicate: () => boolean) {
  for (let attempt = 0; attempt < 100 && !predicate(); attempt++) await Bun.sleep(2)
  expect(predicate()).toBe(true)
}

beforeEach(() => {
  draining = false
  order.length = 0
  state.conversation = null
  state.teamId = 'team-1'
  state.persistFails = false
  state.staleTail = false
  state.released = 0
  installTranscript({
    persistAcceptedConversationTurn: async () => {
      order.push('persist')
      // Resolve on a later tick, so an accept that did not wait would come first.
      await Bun.sleep(5)
      if (state.persistFails) throw new Error('database unavailable')

      return { isNew: true }
    },
  })
})

test('a new conversation is stored once, before its run is accepted', async () => {
  const response = await post('new-1')

  expect(response.status).toBe(200)
  void response.body?.cancel().catch(() => {})
  await settled(() => order.includes('prompt'))
  expect(order).toEqual(['persist', 'accept', 'prompt'])
})

test('a new conversation is known to be owed its turn before it is stored', async () => {
  const reserve = spyOn(deliver, 'reserveDirect').mockImplementation(async () => {
    order.push('reserve')
  })

  installQueueTurn({
    admitQueueableChat: () =>
      Promise.resolve({
        mode: 'run',
        release: () => {},
        item: { id: 'm1', renderedText: 'hi', source: 'app', receivedAt: '' },
      }),
  })
  const response = await post('new-reserved')

  void response.body?.cancel().catch(() => {})
  await settled(() => order.includes('prompt'))
  reserve.mockRestore()
  expect(order).toEqual(['reserve', 'persist', 'accept', 'prompt'])
})

test('a store that fails is the request error: no run, no frame, the claim released', async () => {
  state.persistFails = true
  const response = await post('new-fail')

  expect(response.status).toBeGreaterThanOrEqual(500)
  expect(order).toEqual(['persist'])
  expect(agentRuns.get(agentRunKey(USER, 'stream-new-fail'))).toBeUndefined()
  expect(state.released).toBe(1)
})

test('a stopping server refuses a new conversation without storing its message', async () => {
  draining = true
  const response = await post('new-draining')

  expect(response.status).toBe(503)
  expect(await response.json()).toMatchObject({ error: { code: 'server_draining' } })
  expect(order).toEqual([])
  expect(agentRuns.get(agentRunKey(USER, 'stream-new-draining'))).toBeUndefined()
  expect(state.released).toBe(1)
})

test('a new conversation stored as the server begins to stop still runs', async () => {
  installTranscript({
    persistAcceptedConversationTurn: async () => {
      order.push('persist')
      draining = true

      return { isNew: true }
    },
  })
  const response = await post('new-stored-draining')

  expect(response.status).toBe(200)
  void response.body?.cancel().catch(() => {})
  await settled(() => order.includes('prompt'))
  expect(order).toEqual(['persist', 'accept', 'prompt'])
})

test('an existing conversation is accepted first and stored by the turn, as before', async () => {
  state.conversation = { sessionId: 'old-1', userId: USER, teamId: 'team-1' }
  const response = await post('old-1')

  void response.body?.cancel().catch(() => {})
  await settled(() => order.includes('prompt'))
  expect(order).toEqual(['accept', 'persist', 'prompt'])
})

test('a new conversation without a team is refused before anything is written', async () => {
  state.teamId = undefined
  const response = await post('new-no-team')

  expect(response.status).toBe(400)
  expect(order).toEqual([])
  expect(state.released).toBe(1)
})

test('a new message to a runtime that does not answer queues without asking it for its waits', async () => {
  state.conversation = { sessionId: 'old-2', userId: USER, teamId: 'team-1', claudeCodePreview: {} }
  installExecutionState({ conversationExecutionState: async () => ({ state: 'disconnected' }) })
  // The runtime owns the waits, so asking fails the same way its status read did.
  installPreviewResume({
    resolvePreviewWaitFromChat: () => Promise.reject(new Error('Failed to connect to OpenAB')),
  })
  installQueueTurn({ admitQueueableChat: () => Promise.resolve({ mode: 'queued' }) })
  const response = await post('old-2')

  expect(response.status).toBe(200)
  expect(await response.text()).toContain('atlas-stream-done')
  expect(order).toEqual([])
})

for (const enabled of [false, true]) {
  test(`a linked chat ${enabled ? 'wakes and queues for' : 'refuses'} an offline cloud computer`, async () => {
    const sessionId = `linked-box-${String(enabled)}`
    const runtimeId = localRuntimeId({ userId: USER, deviceId: sessionId, provider: 'codex' })

    config.box.instabox = enabled ? { apiKey: 'test' } : null
    config.agent.publicBackendUrl = 'https://api.example.test'
    state.conversation = { sessionId, userId: USER, teamId: 'team-1' }
    installRuntime({
      resolveConversationChatRuntime: async () => {
        throw new AppError(409, 'runtime_offline', 'The computer is offline.', { runtimeId })
      },
    })
    installPresence({ isDevicePresent: async () => false })
    installDevices({
      getAgentDevice: async () => ({ box: { sandboxId: 'sandbox', teamId: 'team-1' } }),
    })
    installLimit({
      assertCanResume: async () => {
        order.push('check-limit')
      },
      startWithinLimit: async () => {
        order.push('resume')
        throw new Error('not started in this test')
      },
    })
    installAgentDb({
      stampConversationRuntimeInstance: async (_sessionId, id) => {
        expect(id).toBe(runtimeId)
        order.push('stamp')
      },
    })
    installQueueTurn({
      admitQueueableChat: async (request) => {
        expect(request.runtimeOffline).toBe(true)
        order.push('queue')

        return { mode: 'queued' }
      },
    })
    const response = await post(sessionId)

    if (enabled) {
      expect(response.status).toBe(200)
      expect(await response.text()).toContain('atlas-stream-done')
      await settled(() => order.includes('resume'))
      expect(order.toSorted((a, b) => a.localeCompare(b))).toEqual([
        'check-limit',
        'queue',
        'resume',
        'stamp',
      ])
    } else {
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({
        error: {
          code: 'box_unavailable',
          message: 'This computer is unavailable on this server.',
        },
      })
      await Bun.sleep(0)
      expect(order).toEqual([])
    }
  })
}

test('a stale client tail during the Slack lookup is the 409 reply, not an unhandled rejection', async () => {
  state.conversation = { sessionId: 'old-3', userId: USER, teamId: 'team-1' }
  state.staleTail = true
  const unhandled: unknown[] = []
  const onUnhandled = (reason: unknown) => unhandled.push(reason)

  process.on('unhandledRejection', onUnhandled)
  try {
    const response = await post('old-3')

    expect(response.status).toBe(409)
    await Bun.sleep(10)
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
  expect(unhandled).toEqual([])
  expect(order).toEqual([])
})

test('a new conversation asked in Full Access starts in it for the person, not for a task', async () => {
  bypassInits.length = 0
  for (const [id, headers] of [
    ['bypass-person', {}],
    ['bypass-run', { 'x-test-run': '1' }],
  ] as const) {
    const response = await app.request('/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        id,
        streamId: `stream-${id}`,
        teamId: 'team-1',
        permissionMode: 'bypass',
        messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
      }),
    })

    expect(response.status).toBe(200)
    void response.body?.cancel().catch(() => {})
    await settled(() => order.filter((step) => step === 'prompt').length === bypassInits.length)
  }
  expect(bypassInits).toEqual([true, false])
})

test('the credentials a new chat asks for are the person’s choice, not a task’s', async () => {
  const lookups: number[] = []

  for (const [id, headers] of [
    ['creds-person', {}],
    ['creds-run', { 'x-test-run': '1' }],
  ] as const) {
    credentialLookups = 0
    const response = await app.request('/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        id,
        streamId: `stream-${id}`,
        teamId: 'team-1',
        credentialAccess: { allCredentials: true },
        messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
      }),
    })

    expect(response.status).toBe(200)
    void response.body?.cancel().catch(() => {})
    lookups.push(credentialLookups)
  }
  expect(lookups).toEqual([1, 0])
})

test('an approval a task sends through the chat route is marked as not its person’s', async () => {
  const seen: [string, boolean | undefined][] = []

  state.conversation = { sessionId: 'wait-1', userId: USER, teamId: 'team-1' }
  installPreviewResume({
    resolvePreviewWaitFromChat: (args) => {
      seen.push([args.streamId, args.fromAgent])

      return Promise.resolve(null)
    },
  })

  for (const [streamId, headers] of [
    ['approve-run', { 'x-test-run': '1' }],
    ['approve-person', {}],
  ] as const) {
    const response = await app.request('/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        id: 'wait-1',
        teamId: 'team-1',
        streamId,
        resumeReason: 'approval-decision',
        continueAfterInterruption: true,
        messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'ok' }] }],
      }),
    })

    // Let this turn reach its mock before the next suite replaces the preview doubles.
    void response.body?.cancel().catch(() => {})
    await settled(() => order.includes('prompt'))
    order.length = 0
  }
  expect(seen).toEqual([
    ['approve-run', true],
    ['approve-person', false],
  ])
})

test('only its person’s message answers the card it names', async () => {
  answeredCards.length = 0
  for (const [id, headers] of [
    ['card-person', {}],
    ['card-run', { 'x-test-run': '1' }],
  ] as const) {
    state.conversation = { sessionId: id, userId: USER, teamId: 'team-1' }
    const response = await app.request('/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        id,
        streamId: `stream-${id}`,
        teamId: 'team-1',
        decisionReplyTo: 'card-1',
        messages: [{ id: `m-${id}`, role: 'user', parts: [{ type: 'text', text: 'yes' }] }],
      }),
    })

    expect(response.status).toBe(200)
    void response.body?.cancel().catch(() => {})
    await settled(() => order.includes('prompt'))
    order.length = 0
  }
  expect(answeredCards).toEqual(['card-1', undefined])
})

test('a resolved preview wait hands the owner stream to awaitAdoptedPreviewRun and attaches via Redis', async () => {
  const adoptedArgs: { userId: string; sessionId: string; streamId: string }[] = []

  state.conversation = {
    sessionId: 'preview-shared',
    userId: 'owner-other',
    teamId: 'team-1',
    claudeCodePreview: {},
  }
  installExecutionState({
    conversationExecutionState: () =>
      Promise.resolve({
        state: 'active',
        schemaVersion: 2,
        requests: [{ waitId: 'w-1', kind: 'agent-permission', createdAt: 1 }],
      }),
  })
  installPreviewResume({
    resolvePreviewWaitFromChat: () =>
      Promise.resolve({
        waitId: 'w-1',
        userId: USER,
        sessionId: 'preview-shared',
        kind: 'agent-permission',
        createdAt: 1,
      }),
    awaitAdoptedPreviewRun: (userId: string, sessionId: string, streamId: string) => {
      adoptedArgs.push({ userId, sessionId, streamId })

      return Promise.resolve(null)
    },
  })
  installRunStore({
    streamAgentRunFromRedis: (userId: string, _sessionId: string, streamId: string) =>
      Promise.resolve(
        new Response(
          `data: ${JSON.stringify({ type: 'atlas-stream-done', userId, streamId })}\n\n`,
          {
            headers: { 'content-type': 'text/event-stream' },
          },
        ),
      ),
  })

  const response = await post('preview-shared')

  expect(response.status).toBe(200)
  expect(adoptedArgs).toEqual([
    { userId: 'owner-other', sessionId: 'preview-shared', streamId: 'stream-preview-shared' },
  ])
  expect(await response.text()).toContain('owner-other')
})

test.each([false, true])(
  'an answered approval reads its new stream from the start (turn over: %p)',
  async (over) => {
    const sessionId = `preview-adopted-${String(over)}`
    const streamId = `stream-${sessionId}`

    state.conversation = { sessionId, userId: USER, teamId: 'team-1', claudeCodePreview: {} }
    installExecutionState({
      conversationExecutionState: () => Promise.resolve({ state: 'active', schemaVersion: 2 }),
    })
    installPreviewResume({
      resolvePreviewWaitFromChat: () =>
        Promise.resolve({
          waitId: 'w-1',
          userId: USER,
          sessionId,
          kind: 'agent-permission',
          createdAt: 1,
        }),
      awaitAdoptedPreviewRun: () => {
        const run = createAgentRun(USER, sessionId, streamId)

        registerAgentRun(run)
        appendAgentRunFrame(run, `data: ${JSON.stringify({ type: 'tool-approval-request' })}\n\n`)
        if (over) finishAgentRun(run)

        return Promise.resolve(run)
      },
    })
    // As the app sends it: the answer opens a stream it has read nothing of.
    const response = await app.request('/agent/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: sessionId,
        teamId: 'team-1',
        streamId,
        resume: false,
        resumeFrom: 0,
        resumeReason: 'approval-decision',
        continueAfterInterruption: true,
        messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'ok' }] }],
      }),
    })
    const reader = response.body!.getReader()
    let text = ''
    const tooLate = setTimeout(() => void reader.cancel(), 500)

    for (let read = await reader.read(); !read.done; read = await reader.read()) {
      text += new TextDecoder().decode(read.value as Uint8Array)
      if (text.includes('tool-approval-request')) break
    }
    clearTimeout(tooLate)
    await reader.cancel()
    expect(text).toContain('tool-approval-request')
  },
)

test('a fresh POST advertises adopting during preflight, keeps on accept, and clears on error', async () => {
  const calls: { userId: string; streamId: string; kept: boolean }[] = []

  installRunStore({
    withAdoptingStream: async <T>(
      userId: string,
      streamId: string,
      fn: (keep: () => void) => Promise<T>,
    ): Promise<T> => {
      const entry = { userId, streamId, kept: false }

      calls.push(entry)

      return await fn(() => {
        entry.kept = true
      })
    },
  })

  const ok = await post('adopting-ok')

  expect(ok.status).toBe(200)
  void ok.body?.cancel().catch(() => {})
  await settled(() => order.includes('prompt'))

  state.persistFails = true
  const failed = await post('adopting-fail')

  expect(failed.status).toBeGreaterThanOrEqual(500)

  const resume = await app.request('/agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: 'adopting-resume',
      streamId: 'stream-adopting-resume',
      teamId: 'team-1',
      resume: true,
      messages: [],
    }),
  })

  expect(resume.status).toBe(409)
  expect(calls).toEqual([
    { userId: USER, streamId: 'stream-adopting-ok', kept: true },
    { userId: USER, streamId: 'stream-adopting-fail', kept: false },
  ])
})

test('a resend outside the queue checks for a prior answer under the session claim', async () => {
  const sessionId = 'resent-direct'
  const { claimAgentRunForSession } = await import('./run-registry')
  const reads: string[][] = []

  state.conversation = { sessionId, userId: USER, teamId: 'team-1' }
  installQueueTurn({ admitQueueableChat: async () => null })
  installAgentDb({
    hasBeenAnswered: async (...args) => {
      reads.push(args)
      expect(await claimAgentRunForSession(USER, sessionId)).toBeNull()

      return true
    },
  })
  const response = await post(sessionId)
  const reader = response.body!.getReader()
  const first = new TextDecoder().decode((await reader.read()).value)

  await reader.cancel().catch(() => {})
  expect(first).toContain('atlas-stream-done')
  expect(reads).toEqual([[sessionId, USER, 'm1']])
  expect(order).toEqual([])
  const next = await claimAgentRunForSession(USER, sessionId)

  expect(next).toBeFunction()
  next?.()
})

test('an invalid resend id never enters the history query and releases the claim', async () => {
  const sessionId = 'invalid-direct'
  const { claimAgentRunForSession } = await import('./run-registry')
  let reads = 0

  state.conversation = { sessionId, userId: USER, teamId: 'team-1' }
  installQueueTurn({ admitQueueableChat: async () => null })
  installAgentDb({
    hasBeenAnswered: async () => {
      reads++

      return false
    },
  })
  const response = await post(sessionId, {})

  expect(response.status).toBe(400)
  expect(reads).toBe(0)
  expect(order).toEqual([])
  const next = await claimAgentRunForSession(USER, sessionId)

  expect(next).toBeFunction()
  next?.()
})

test('a message of only a file or a crop drops what Skyberga had left too', async () => {
  const stop = spyOn(skybergaStop, 'stopSkybergaSteps').mockResolvedValue()
  const chat = (sessionId: string) => ({ sessionId, userId: USER, teamId: 'team-1' })
  const upload = { type: 'transfer-upload', filename: 'crop.png', mediaType: 'image/png' }

  try {
    for (const [id, headers] of [
      ['crop-1', { 'x-test-app': '1' }],
      ['token-2', {}],
    ] as const) {
      order.length = 0
      state.conversation = chat(id)
      const response = await post(id, 'm1', headers, [{ type: 'data-attachment', data: upload }])

      expect(response.status).toBe(200)
      void response.body?.cancel().catch(() => {})
      await settled(() => order.includes('prompt'))
    }
    expect(stop.mock.calls).toEqual([[chat('crop-1')]])
  } finally {
    stop.mockRestore()
  }
})

test('a message the person typed drops what Skyberga had left in that chat', async () => {
  const stop = spyOn(skybergaStop, 'stopSkybergaSteps').mockResolvedValue()
  const chat = (sessionId: string) => ({ sessionId, userId: USER, teamId: 'team-1' })

  try {
    for (const [id, headers] of [
      ['typed-1', { 'x-test-app': '1' }],
      ['token-1', {}],
    ] as const) {
      order.length = 0
      state.conversation = chat(id)
      const response = await post(id, 'm1', headers)

      expect(response.status).toBe(200)
      void response.body?.cancel().catch(() => {})
      await settled(() => order.includes('prompt'))
    }
    expect(stop.mock.calls).toEqual([[chat('typed-1')]])
  } finally {
    stop.mockRestore()
  }
})
