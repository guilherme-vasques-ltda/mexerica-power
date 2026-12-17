import '@/routes/agent'

import { expect, test } from 'bun:test'

import {
  OpenAbConnectionLostError,
  OpenAbRpcError,
} from '@/lib/claude-code-preview/openab-acp-errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { real as realDbModule, useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { activeExclusionsForSession } from '@/mexerica/turn-guards/write-doubt-store'

import { persistHandedOffPreviewTurn } from './chat-preview-finish'
import { runClaudeCodePreviewChatTurn } from './chat-preview-turn'
import { createAgentRun } from './run-registry'
import { streamAgentRunResponse } from './run-stream'

import type { appendTranscriptMessages } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'

type TranscriptMessages = Parameters<typeof appendTranscriptMessages>[0]['messages']

const persisted: { messages: TranscriptMessages }[] = []
let seeded: TranscriptMessages = []
let disconnectStorageFailure: 'write' | 'read' | undefined
let cause: string | Error = ''
let prompts = 0
let cleared = 0
let carried: PendingUserMessage[] = []
/** Set to stop that run before its prompt is sent, as the real prompt reports it. */
let stopBeforeSend: ReturnType<typeof createAgentRun> | null = null
/** Set to lose the connection before the turn ran any tool. */
let beforeAnyTool = false
let failPrepare: Error | null = null
let guardDb: ReturnType<typeof realDbModule.db> | null = null

useDb({
  db: () => guardDb ?? realDbModule.db(),
})
useRedis({ redisEnabled: () => false, withRedis: async () => null })
/** Messages a requeue took back out of the transcript. */
const unstored: string[][] = []

useAgentDb({
  appendTranscriptMessages: (args) => {
    if (disconnectStorageFailure === 'write') return Promise.reject(new Error('write unavailable'))
    const occupied = new Set(seeded.map((message) => message.id))
    const messages = [...seeded, ...args.messages.filter((message) => !occupied.has(message.id))]

    persisted.push({ messages })

    return Promise.resolve({
      isNew: false,
      count: messages.length,
      lastIndex: messages.length - 1,
    })
  },
  getConversationMessages: async () => {
    if (disconnectStorageFailure === 'read') throw new Error('read unavailable')

    return persisted.at(-1)!.messages.map((message) => ({
      ...message,
      messageId: message.id,
      createdAt: new Date(),
    }))
  },
  unstoreRequeuedMessages: (args) => {
    unstored.push(args.messageIds)

    return Promise.resolve()
  },
})
useChatPreviewPrepare({
  preparePreviewTurn: async () => {
    if (failPrepare) throw failPrepare

    return {
      memory: null,
      systemPrompt: undefined,
      message: 'fix it',
      freshSessionMessage: () => 'fix it',
      carried,
      openPromptSuggestion: () => Promise.resolve(),
      clearActiveTurn: async () => {
        cleared++
      },
    }
  },
  carriedUserMessages: () => [],
})
useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (args) => {
    prompts++
    if (stopBeforeSend) {
      stopBeforeSend.abortController.abort()

      return { stopReason: 'cancelled', unsent: true }
    }
    if (beforeAnyTool) throw cause instanceof Error ? cause : new Error(cause)
    args.onTextDelta('Saved the first change.')
    args.onAgentUpdate?.({
      kind: 'tool',
      toolCallId: 'saved',
      title: 'Write file',
      status: 'completed',
      rawInput: { path: 'fix.go' },
      rawOutput: 'saved',
    })
    args.onTextDelta('Now running the tests.')
    args.onAgentUpdate?.({
      kind: 'tool',
      toolCallId: 'pending',
      title: 'Run tests',
      status: 'in_progress',
      rawInput: { command: 'go test' },
    })
    throw cause instanceof Error ? cause : new Error(cause)
  },
})

test('runtime failures persist partial work and close dangling tools instead of successful answers', async () => {
  for (const failure of [
    { error: 'ENOSPC: no space left on device', reason: 'error' },
    { error: 'Agent exceeded hard timeout (1800s)', reason: 'timeout' },
  ]) {
    cause = failure.error
    const run = createAgentRun('user-failure', 'session-failure', `run-${failure.reason}`)

    await expect(
      runClaudeCodePreviewChatTurn({
        run,
        sessionId: run.sessionId,
        userId: run.userId,
        teamId: 'team-failure',
        messages: [{ id: 'user-message', role: 'user', parts: [{ type: 'text', text: 'fix it' }] }],
        origin: 'user' as const,
        firstMessage: 'fix it',
        locale: 'en-US',
        endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'test' },
      }),
    ).rejects.toThrow(failure.error)

    const messages = persisted.at(-1)!.messages

    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant'])
    expect(messages.at(-1)!.parts).toEqual([
      expect.objectContaining({ type: 'text', text: 'Saved the first change.' }),
      expect.objectContaining({
        toolCallId: 'saved',
        state: 'output-available',
        output: 'saved',
      }),
      expect.objectContaining({ type: 'text', text: 'Now running the tests.' }),
      expect.objectContaining({ toolCallId: 'pending', state: 'output-error' }),
      expect.objectContaining({ type: 'turn-interrupted', reason: failure.reason }),
    ])
    expect(messages.at(-1)!.parts).toContainEqual(
      expect.objectContaining({
        type: 'turn-interrupted',
        diagnostics: expect.objectContaining({
          streamId: run.streamId,
          error: failure.error,
          lastOutputAt: expect.any(String),
          lastTool: expect.objectContaining({ toolCallId: 'pending', status: 'pending' }),
        }),
      }),
    )
    expect(run.frames.join('')).toContain('turn-interrupted')
    expect(run.frames.join('')).not.toContain('atlas-turn-complete')
  }
  expect(cleared).toBe(2)
})

const offline = 'The computer running this agent is offline'
const turnArgs = (run: ReturnType<typeof createAgentRun>) => ({
  run,
  sessionId: run.sessionId,
  userId: run.userId,
  teamId: 'team-failure',
  messages: [
    {
      id: 'user-message',
      role: 'user' as const,
      parts: [{ type: 'text' as const, text: 'fix it' }],
    },
  ],
  origin: 'user' as const,
  firstMessage: 'fix it',
  locale: 'en-US',
  endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'test' },
})

test('a connection lost before the runtime admitted the prompt stays an actionable failure', async () => {
  cause = new OpenAbConnectionLostError(offline)
  const run = createAgentRun('user-failure', 'session-failure', 'run-lost-before-admission')

  await expect(runClaudeCodePreviewChatTurn(turnArgs(run))).rejects.toThrow(offline)

  expect(persisted.at(-1)!.messages.at(-1)!.parts).toContainEqual(
    expect.objectContaining({ type: 'turn-interrupted' }),
  )
  expect(run.frames.join('')).toContain('turn-interrupted')
  expect(run.frames.join('')).not.toContain('atlas-turn-complete')
})

test('a lost runtime connection hands the turn to the reattached session instead of failing it', async () => {
  cause = new OpenAbConnectionLostError(offline, true)
  const run = createAgentRun('user-failure', 'session-failure', 'run-connection-lost')

  // It ran a tool, which a second run of the turn would run again (#6001).
  expect(await runClaudeCodePreviewChatTurn(turnArgs(run))).toBe('connection-lost-after-tools')

  const parts = persisted.at(-1)!.messages.at(-1)!.parts

  expect(parts).toContainEqual(
    expect.objectContaining({
      toolCallId: 'pending',
      state: 'output-error',
      errorText: expect.stringContaining('could not be confirmed'),
    }),
  )
  expect(parts).not.toContainEqual(expect.objectContaining({ type: 'turn-interrupted' }))
  expect(run.frames.join('')).not.toContain('turn-interrupted')
  expect(run.frames.join('')).toContain('atlas-turn-complete')
  expect(run.done).toBe(true)
})

test('an admitted local turn stores and streams one uncertain result without resending', async () => {
  const before = prompts

  cause = new OpenAbConnectionLostError(offline, true)
  const run = createAgentRun('user-failure', 'session-failure', 'run-local-connection-lost')
  const args = turnArgs(run)

  expect(
    await runClaudeCodePreviewChatTurn({
      ...args,
      endpoint: { ...args.endpoint, local: { userId: 'device-owner', deviceId: 'mac' } },
    }),
  ).toBe('local-connection-lost')
  expect(prompts - before).toBe(1)

  const messages = persisted.at(-1)!.messages
  const notice = messages.at(-1)

  expect(notice?.id).toMatch(/^local-turn-disconnect:[0-9a-f-]+$/u)
  expect(notice).toMatchObject({
    metadata: { sender: { type: 'system' } },
    parts: [{ type: 'text', text: expect.stringContaining('The turn was not sent again.') }],
  })
  expect(messages.at(-2)!.parts).toContainEqual(
    expect.objectContaining({
      toolCallId: 'pending',
      errorText: expect.stringContaining('could not be confirmed'),
    }),
  )
  const catchUp = run.frames.filter((frame) => frame.includes('atlas-transcript-tail'))

  expect(catchUp).toHaveLength(1)
  expect(catchUp[0]).toContain(notice!.id)
  expect(run.frames.join('')).not.toContain('turn-interrupted')
})

test('a persisted client ID cannot hide the local disconnect notice on SSE reconnect', async () => {
  cause = new OpenAbConnectionLostError(offline, true)
  const run = createAgentRun('user-failure', 'session-failure', 'client-stream')
  const args = turnArgs(run)
  const message = { ...args.messages[0]!, id: 'client-stream:connection-lost' }

  seeded = [message]
  try {
    await runClaudeCodePreviewChatTurn({
      ...args,
      messages: [message],
      endpoint: { ...args.endpoint, local: { userId: 'device-owner', deviceId: 'mac' } },
    })
    const messages = persisted.at(-1)!.messages
    const notices = messages.filter((entry) => entry.metadata?.sender.type === 'system')

    expect(messages[0]).toEqual(message)
    expect(notices).toHaveLength(1)

    const noticeId = notices[0]!.id

    expect(noticeId).not.toBe(message.id)
    const frame = run.frames.findIndex((entry) => entry.includes('atlas-transcript-tail'))

    expect(frame).toBeGreaterThanOrEqual(0)
    const resumed = await streamAgentRunResponse(run, frame).text()
    const alreadyRead = await streamAgentRunResponse(run, frame + 1).text()

    expect(resumed.split(noticeId)).toHaveLength(2)
    expect(alreadyRead).not.toContain(noticeId)
  } finally {
    seeded = []
  }
})

test('local disconnect still warns on the stream if storing or reading back the notice fails', async () => {
  for (const failure of ['write', 'read'] as const) {
    const run = createAgentRun('user-failure', 'session-failure', `run-local-lost-${failure}`)
    const frames: Record<string, unknown>[] = []

    disconnectStorageFailure = failure
    try {
      await persistHandedOffPreviewTurn({
        ...turnArgs(run),
        provider: 'claude-code',
        orderedParts: [],
        steered: [],
        onLocalDisconnect: (frame) => {
          frames.push(frame)
        },
      })
    } finally {
      disconnectStorageFailure = undefined
    }
    expect(frames).toEqual([
      expect.objectContaining({
        type: 'turn-interrupted',
        reason: 'cancelled',
        message: expect.stringContaining('The turn was not sent again.'),
      }),
    ])
  }
})

test('a connection lost before the turn ran any tool is a plain connection loss', async () => {
  cause = new OpenAbConnectionLostError(offline, true)
  beforeAnyTool = true
  try {
    const run = createAgentRun('user-failure', 'session-failure', 'run-lost-before-tools')

    expect(await runClaudeCodePreviewChatTurn(turnArgs(run))).toBe('connection-lost')
  } finally {
    beforeAnyTool = false
  }
})

test('a typed backend deadline reaches persisted interruption diagnostics', async () => {
  const { OpenAbTimeoutError } = await import('@/lib/claude-code-preview/turn-diagnostics')

  cause = new OpenAbTimeoutError('OpenAB ACP session/prompt timed out', 'inactivity', 12345)
  const run = createAgentRun('user-failure', 'session-failure', 'run-backend-timeout')

  await expect(runClaudeCodePreviewChatTurn(turnArgs(run))).rejects.toThrow('timed out')
  expect(persisted.at(-1)!.messages.at(-1)!.parts).toContainEqual(
    expect.objectContaining({
      type: 'turn-interrupted',
      diagnostics: expect.objectContaining({
        source: 'backend',
        timeoutKind: 'inactivity',
        timeoutMs: 12345,
      }),
    }),
  )
})

test('an app message refused by the runtime records nothing, so the app sends it again', async () => {
  const { AppError } = await import('@/lib/errors')

  cause = new AppError(409, 'runtime_not_accepting_message', 'Responding…')
  const before = persisted.length
  const run = createAgentRun('user-failure', 'session-failure', 'run-refused')

  await expect(
    runClaudeCodePreviewChatTurn({ ...turnArgs(run), clientResendsRefusal: true }),
  ).rejects.toMatchObject({ code: 'runtime_not_accepting_message' })
  expect(persisted).toHaveLength(before)
  expect(run.frames.join('')).not.toContain('turn-interrupted')
})

test('an answer whose computer is offline records nothing, so it waits and is not asked again', async () => {
  const { AppError } = await import('@/lib/errors')

  cause = new AppError(409, 'runtime_offline', 'The computer running this agent is offline.')
  const before = persisted.length
  const run = createAgentRun('user-failure', 'session-failure', 'run-offline')

  await expect(
    runClaudeCodePreviewChatTurn({ ...turnArgs(run), clientResendsRefusal: true }),
  ).rejects.toMatchObject({ code: 'runtime_offline' })
  expect(persisted).toHaveLength(before)
  expect(run.frames.join('')).not.toContain('turn-interrupted')
})

test('a queued turn whose agent is out of usage records nothing, so it waits in the queue', async () => {
  cause = new OpenAbRpcError(
    "**Internal Error** (code: -32603)\nInternal error: You've hit your weekly limit · resets 4pm (UTC)",
    -32603,
  )
  const before = persisted.length
  const run = createAgentRun('user-failure', 'session-failure', 'run-usage-limit')

  await expect(
    runClaudeCodePreviewChatTurn({
      ...turnArgs(run),
      clientResendsRefusal: true,
      waitsOutUsage: true,
    }),
  ).rejects.toThrow('weekly limit')
  expect(persisted).toHaveLength(before)
})

// Claude Code reports a 429 after its own retries on any model call in the turn, so one arrives
// here, where the agent has already written a file. Sending that message again would write it twice.
test('a provider 429 once the turn has run a tool is recorded, and its queued message stays drained', async () => {
  const { drainPendingUserMessages } = await import('@/lib/agent/pending-messages')

  cause = new OpenAbRpcError(
    '**Internal Error** (code: -32603)\nInternal error: API Error: 429 {"type":"error"}',
    -32603,
  )
  carried = [
    {
      id: 'queued-429',
      renderedText: 'also this',
      source: 'app',
      receivedAt: '2026-11-30T00:00:00Z',
    },
  ]
  const before = persisted.length
  const run = createAgentRun('user-failure', 'session-failure', 'run-rate-limited')

  await expect(
    runClaudeCodePreviewChatTurn({ ...turnArgs(run), clientResendsRefusal: true }),
  ).rejects.toThrow('429')
  carried = []
  expect(persisted).toHaveLength(before + 1)
  expect(persisted.at(-1)!.messages.at(-1)!.parts).toContainEqual(
    expect.objectContaining({ type: 'turn-interrupted' }),
  )
  expect(await drainPendingUserMessages('user-failure', 'session-failure')).toEqual([])
})

test('a refused turn is still recorded when nobody resends it', async () => {
  const { AppError } = await import('@/lib/errors')

  cause = new AppError(409, 'runtime_not_accepting_message', 'Responding…')
  // A thread, trigger or channel message has no sender that resends it.
  const headless = createAgentRun('user-failure', 'session-failure', 'run-refused-headless')

  await expect(runClaudeCodePreviewChatTurn(turnArgs(headless))).rejects.toThrow('Responding…')
  expect(persisted.at(-1)!.messages.at(-1)!.parts).toContainEqual(
    expect.objectContaining({ type: 'turn-interrupted' }),
  )
})

test('an app refusal puts the queued messages it drained back for the resent turn', async () => {
  const { AppError } = await import('@/lib/errors')
  const { drainPendingUserMessages } = await import('@/lib/agent/pending-messages')

  cause = new AppError(409, 'runtime_not_accepting_message', 'Responding…')
  carried = [
    { id: 'queued', renderedText: 'also this', source: 'app', receivedAt: '2026-10-13T00:00:00Z' },
  ]
  const before = persisted.length
  const run = createAgentRun('user-failure', 'session-failure', 'run-refused-carried')

  await expect(
    runClaudeCodePreviewChatTurn({ ...turnArgs(run), clientResendsRefusal: true }),
  ).rejects.toThrow('Responding…')
  carried = []
  expect(persisted).toHaveLength(before)
  expect(await drainPendingUserMessages('user-failure', 'session-failure')).toEqual([
    expect.objectContaining({ id: 'queued', renderedText: 'also this' }),
  ])
})

const waiting = (id: string, text: string): PendingUserMessage => ({
  id,
  renderedText: text,
  source: 'app',
  receivedAt: '2026-11-15T00:00:00Z',
})

test('Stop before the agent receives a queued message puts it back instead of recording it', async () => {
  const { drainPendingUserMessages } = await import('@/lib/agent/pending-messages')
  const { enqueuePendingUserMessage } = await import('@/lib/agent/pending-messages')
  const queued = waiting('user-message', 'fix it')

  carried = [waiting('queued-behind', 'also this')]
  const before = persisted.length
  const run = createAgentRun('user-failure', 'session-failure', 'run-stopped-unsent')

  // Launched from the queue, it waits there until its agent answers.
  await enqueuePendingUserMessage('user-failure', 'session-failure', queued)

  stopBeforeSend = run
  try {
    await runClaudeCodePreviewChatTurn({ ...turnArgs(run), queued })
  } finally {
    stopBeforeSend = null
    carried = []
  }
  expect(persisted).toHaveLength(before)
  expect(run.frames.join('')).not.toContain('turn-interrupted')
  expect(run.done).toBe(true)
  expect(unstored.at(-1)).toEqual(['user-message', 'queued-behind'])
  expect(await drainPendingUserMessages('user-failure', 'session-failure')).toEqual([
    expect.objectContaining({ id: 'user-message', attempts: 1 }),
    expect.objectContaining({ id: 'queued-behind' }),
  ])
})

const outOfUsage = () =>
  new OpenAbRpcError(
    "**Internal Error** (code: -32603)\nInternal error: You've hit your session limit · resets 8am (UTC)",
    -32603,
  )

test("a person's queued message whose agent is out of usage goes back to the queue, unrecorded", async () => {
  const { drainPendingUserMessages, enqueuePendingUserMessage } =
    await import('@/lib/agent/pending-messages')
  const queued = waiting('user-message', 'fix it')

  cause = outOfUsage()
  const before = persisted.length
  const run = createAgentRun('user-failure', 'session-failure', 'run-usage-queued')

  await enqueuePendingUserMessage('user-failure', 'session-failure', queued)
  await expect(runClaudeCodePreviewChatTurn({ ...turnArgs(run), queued })).rejects.toMatchObject({
    code: 'message_queued',
  })
  expect(persisted).toHaveLength(before)
  // #4816: the copy stored before the refusal leaves the transcript; it shows only as waiting.
  expect(unstored.at(-1)).toEqual(['user-message'])
  expect(await drainPendingUserMessages('user-failure', 'session-failure')).toEqual([
    expect.objectContaining({ id: 'user-message', attempts: 1, usageHold: expect.any(Object) }),
  ])
})

test('a queued message its agent starts on leaves the queue; taken back before that, the turn stops', async () => {
  const { enqueuePendingUserMessage, hasPendingUserMessages } =
    await import('@/lib/agent/pending-messages')
  const queued = waiting('user-message', 'fix it')

  cause = 'ENOSPC: no space left on device'
  await enqueuePendingUserMessage('user-failure', 'session-failure', queued)
  const ran = createAgentRun('user-failure', 'session-failure', 'run-handed-off')

  await expect(runClaudeCodePreviewChatTurn({ ...turnArgs(ran), queued })).rejects.toThrow()
  expect(ran.abortController.signal.aborted).toBe(false)
  expect(await hasPendingUserMessages('user-failure', 'session-failure')).toBe(false)

  // Not in the queue when the agent answers: its sender took it back.
  const takenBack = createAgentRun('user-failure', 'session-failure', 'run-taken-back')

  await runClaudeCodePreviewChatTurn({ ...turnArgs(takenBack), queued }).catch(() => {})
  expect(takenBack.abortController.signal.aborted).toBe(true)
  expect(await hasPendingUserMessages('user-failure', 'session-failure')).toBe(false)
})

test('a direct send whose agent is out of usage is still recorded with the reason', async () => {
  cause = outOfUsage()
  const run = createAgentRun('user-failure', 'session-failure', 'run-usage-direct')

  await expect(
    runClaudeCodePreviewChatTurn({
      ...turnArgs(run),
      queued: waiting('user-message', 'fix it'),
      direct: true,
    }),
  ).rejects.toThrow('session limit')
  expect(persisted.at(-1)!.messages.at(-1)!.parts).toContainEqual(
    expect.objectContaining({ type: 'turn-interrupted' }),
  )
})

// #2872: a direct send carries its message too, for a refusal to queue, and Stop used to queue it.
test('Stop before the agent receives a direct send records the stop and keeps what waited behind it', async () => {
  const { drainPendingUserMessages } = await import('@/lib/agent/pending-messages')

  carried = [waiting('queued-behind', 'also this')]
  const run = createAgentRun('user-failure', 'session-failure', 'run-stopped-unsent-direct')

  stopBeforeSend = run
  try {
    await runClaudeCodePreviewChatTurn({
      ...turnArgs(run),
      queued: waiting('user-message', 'fix it'),
      direct: true,
    })
  } finally {
    stopBeforeSend = null
    carried = []
  }
  expect(persisted.at(-1)!.messages.map((message) => message.role)).toEqual(['user', 'assistant'])
  // The direct send stays recorded; only what waited behind it goes back.
  expect(unstored.at(-1)).toEqual(['queued-behind'])
  expect(run.frames.join('')).toContain('turn-interrupted')
  expect(await drainPendingUserMessages('user-failure', 'session-failure')).toEqual([
    expect.objectContaining({ id: 'queued-behind' }),
  ])
})

function createGuardTestDb() {
  const docs = new Map<string, Record<string, unknown>>()
  const matches = (doc: Record<string, unknown>, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([k, v]) => {
      if (v && typeof v === 'object' && '$in' in v && Array.isArray(v.$in)) {
        return v.$in.includes(doc[k])
      }

      return doc[k] === v
    })
  const col = {
    findOne: (filter: Record<string, unknown>) =>
      Promise.resolve([...docs.values()].find((doc) => matches(doc, filter)) ?? null),
    countDocuments: (filter: Record<string, unknown>) =>
      Promise.resolve([...docs.values()].filter((doc) => matches(doc, filter)).length),
    updateOne: (
      filter: Record<string, unknown>,
      update: { $set?: Record<string, unknown>; $setOnInsert?: Record<string, unknown> },
      opts?: { upsert?: boolean },
    ) => {
      const hit = [...docs.values()].find((doc) => matches(doc, filter))

      if (hit) {
        if (update.$set) Object.assign(hit, update.$set)

        return Promise.resolve({ modifiedCount: 1, upsertedCount: 0 })
      }
      if (!opts?.upsert) return Promise.resolve({ modifiedCount: 0, upsertedCount: 0 })
      const doc = { ...filter, ...update.$setOnInsert, ...update.$set }

      docs.set(String(doc.toolCallId), doc)

      return Promise.resolve({ modifiedCount: 0, upsertedCount: 1 })
    },
    updateMany: (filter: Record<string, unknown>, update: { $set?: Record<string, unknown> }) => {
      let modifiedCount = 0

      for (const doc of docs.values()) {
        if (!matches(doc, filter)) continue
        if (update.$set) Object.assign(doc, update.$set)
        modifiedCount++
      }

      return Promise.resolve({ modifiedCount })
    },
    find: () => ({
      sort: () => ({
        limit: () => ({
          toArray: () => Promise.resolve([]),
        }),
      }),
    }),
  }

  return {
    docs,
    db: { collection: () => col } as unknown as ReturnType<typeof realDbModule.db>,
  }
}

test('resent failed turns still promote open writes to doubt and release tracking', async () => {
  const { enqueuePendingUserMessage } = await import('@/lib/agent/pending-messages')
  const guard = createGuardTestDb()
  const sessionId = 'session-resent-doubt'
  const queued = waiting('user-message', 'fix it')

  guardDb = guard.db
  cause = outOfUsage()
  await enqueuePendingUserMessage('user-failure', sessionId, queued)
  const run = createAgentRun('user-failure', sessionId, 'run-resent-doubt', {
    requestId: 'turn-resent-doubt',
    userId: 'user-failure',
    sessionId,
    streamId: 'run-resent-doubt',
    route: '/agent/chat',
    method: 'POST',
  })

  try {
    await expect(
      runClaudeCodePreviewChatTurn({ ...turnArgs(run), sessionId, queued }),
    ).rejects.toMatchObject({ code: 'message_queued' })
  } finally {
    guardDb = null
  }
  expect(guard.docs.get('pending')?.state).toBe('doubt')
  expect(activeExclusionsForSession(sessionId)).toEqual({ turnKeys: [], toolCallIds: [] })
})

test('early throws in preparePreviewTurn still release write-doubt turn tracking', async () => {
  const sessionId = 'session-early-throw'
  const run = createAgentRun('user-failure', sessionId, 'run-early-throw', {
    requestId: 'turn-early-throw',
    userId: 'user-failure',
    sessionId,
    streamId: 'run-early-throw',
    route: '/agent/chat',
    method: 'POST',
  })

  failPrepare = new Error('prepare blew up')
  try {
    await expect(runClaudeCodePreviewChatTurn({ ...turnArgs(run), sessionId })).rejects.toThrow(
      'prepare blew up',
    )
  } finally {
    failPrepare = null
  }
  expect(activeExclusionsForSession(sessionId)).toEqual({ turnKeys: [], toolCallIds: [] })
})
