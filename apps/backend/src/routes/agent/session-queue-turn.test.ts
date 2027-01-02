// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
  removePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { installQueuedTurnStarter, requeueTurnQueue } from '@/lib/agent/session-released'
import { traceParent } from '@/lib/agent/trace-store/span'
import { queuedRefusal, refusal } from '@/lib/claude-code-preview/runtime-refusal'
import { AppError, errorHandler } from '@/lib/errors'
import * as skybergaStop from '@/mexerica/skyberga/steps-stop'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentTranscript } from '@/lib/test/doubles/agent-transcript'
import { useBoxWake } from '@/lib/test/doubles/box-wake'
import { useChatPreviewTurn } from '@/lib/test/doubles/chat-preview-turn'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { claimAgentRunOrEnqueue } from './claim-or-enqueue'
import { answeringIds } from './decision-reply'
import {
  appendAgentRunDone,
  appendAgentRunError,
  appendAgentRunFrame,
  finishAgentRun,
} from './run-frames'
import { agentRuns, createAgentRun, registerAgentRun } from './run-registry'
import { queuedChatBody } from './session-queue-body'
import { queueForOfflineComputer } from './session-queue-offline'
import { queueForSignIn } from './session-queue-sign-in'
import {
  admitQueueableChat,
  launchQueuedChatTurn,
  queuedChatContext,
  queuedChatReply,
} from './session-queue-turn'

import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const TEAMMATE = '64b5f1c2e4b0a1d2c3e4f5a7'
const SESSION = 'session-queue'
const conversation = { sessionId: SESSION, userId: OWNER, teamId: 'team' } as AgentConversation
let caller = OWNER

// Turn admission looks the conversation up; none here means no move is running.
// The durable queue order (MEP-796) counts up like MongoDB's counter.
let queueSequence = 0

useDb({
  db: () => ({
    collection: () => ({
      findOne: async () => null,
      findOneAndUpdate: async () => ({ seq: ++queueSequence }),
      updateOne: async () => ({ matchedCount: 1 }),
    }),
  }),
})
useIdentity({
  authenticateToken: async () => ({ user: { id: caller } }),
  getTeamMembership: async () => ({ role: 'MEMBER' }) as never,
})
let boxOffline = true
const woken: (string | undefined)[] = []
const stamped: string[] = []

const installAgentDb = useAgentDb({
  unstoreFailedReply: async () => {},
  getReadableConversation: async () => conversation,
  // The open card a queued reply answers, read back when the queue is listed.
  getConversationBySessionId: async () => asked('open'),
  stampConversationRuntimeInstance: async (_sessionId, runtimeId) => {
    stamped.push(runtimeId)
  },
})
const installAgentTranscript = useAgentTranscript({})
const installPreviewTurn = useChatPreviewTurn({})
const installPreviewRuntime = useClaudeCodePreviewRuntime({})

useBoxWake({
  wakeOfflineBox: async (runtimeId) => {
    woken.push(runtimeId)

    return boxOffline
  },
})

const { agent } = await import('./router')
const app = new Hono().route('/agent', agent).onError(errorHandler)

const message = (id: string): UIMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: `text ${id}` }],
})

function admit(id: string, overrides: Partial<Parameters<typeof admitQueueableChat>[0]> = {}) {
  return admitQueueableChat({
    body: { id: SESSION, messages: [message(id)] },
    conversation,
    runOwnerUserId: OWNER,
    userId: OWNER,
    streamId: `stream-${id}`,
    readOnlyResume: false,
    clientView: [message(id)],
    snapshot: undefined,
    context: { locale: 'en', localTools: true, kubeContext: 'prod' },
    credentialAccess: undefined,
    ...overrides,
  })
}

function busy() {
  const run = createAgentRun(OWNER, SESSION, 'stream-busy', {
    requestId: 'request-busy',
    userId: OWNER,
    sessionId: SESSION,
    streamId: 'stream-busy',
    route: 'agent.thread',
    method: 'TRIGGER',
  })

  registerAgentRun(run)

  return () => {
    run.done = true
    run.releaseOwnership()
    agentRuns.delete(run.key)
  }
}

const request = (path: string, method = 'GET') =>
  app.request(`/agent${path}`, { method, headers: { Authorization: 'Bearer test-token' } })

beforeEach(() => {
  caller = OWNER
})
afterEach(async () => {
  await clearPendingUserMessages(OWNER, SESSION)
})

test('a continuation keeps the earlier admission', async () => {
  expect(
    await admit('a', {
      body: { id: SESSION, messages: [message('a')], continueAfterInterruption: true },
    }),
  ).toBeNull()
})

test("a new conversation's first message takes the queue too: it runs now on a free session", async () => {
  const admitted = await admit('first', { conversation: null })

  expect(admitted?.mode).toBe('run')
  // Kept for the turn, so a refusal puts it back in the queue instead of losing it.
  if (admitted?.mode === 'run') {
    expect(admitted.item).toMatchObject({ id: 'first', chat: { streamId: 'stream-first' } })
    admitted.release()
  }
})

test('a send while the session is busy waits, never refused', async () => {
  const done = busy()

  try {
    // A Slack-bound send answered 409 here before.
    expect(await admit('slack')).toEqual({ mode: 'queued' })
    // A conversation not stored yet has nothing to wait in: its send runs, and its
    // first turn stores it before the runtime can refuse and requeue it.
    const fresh = await admit('fresh', { conversation: null })

    expect(fresh?.mode).toBe('run')
    if (fresh?.mode === 'run') expect(fresh.item.id).toBe('fresh')
  } finally {
    done()
  }
  expect((await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)).toEqual(['slack'])
})

test('a free session runs the message now and holds the claim for it', async () => {
  const admitted = await admit('now')

  expect(admitted?.mode).toBe('run')
  // Kept for the turn: a runtime refusal mid-start requeues it at the head.
  if (admitted?.mode === 'run') {
    expect(admitted.item).toMatchObject({ id: 'now', chat: { streamId: 'stream-now' } })
    admitted.release()
  }
  expect(await listPendingUserMessages(OWNER, SESSION)).toEqual([])
})

test('a busy session queues the message with the context its device sent it with', async () => {
  const done = busy()

  try {
    expect(
      (
        await admit('later', {
          context: { locale: 'en', localTools: true, kubeContext: 'prod' },
        })
      )?.mode,
    ).toBe('queued')
  } finally {
    done()
  }
  const [queued] = await listPendingUserMessages(OWNER, SESSION)

  expect(queued).toMatchObject({
    id: 'later',
    source: 'app',
    actorUserId: OWNER,
    renderedText: 'text later',
    chat: {
      streamId: 'stream-later',
      localTools: true,
      kubeContext: 'prod',
      locale: 'en',
    },
  })
})

test('a runtime-started turn that never saw its end does not hold the session', async () => {
  // A turn the runtime started on its own (here: one carried across a backend
  // rollout) stayed open after the runtime went idle. Every message then
  // queued behind it, with nothing left to release the claim.
  const run = createAgentRun(
    OWNER,
    SESSION,
    'stream-autonomous',
    {
      requestId: 'request-autonomous',
      userId: OWNER,
      sessionId: SESSION,
      streamId: 'stream-autonomous',
      route: 'claude-code/autonomous',
      method: 'RUNTIME',
    },
    { runtimeOwned: true },
  )

  registerAgentRun(run)
  try {
    const admitted = await admit('after-idle', {
      snapshot: {
        schemaVersion: 2,
        state: 'idle',
        actions: { send: true, cancel: false, steer: false },
      },
    })

    expect(admitted?.mode).toBe('run')
    if (admitted?.mode === 'run') admitted.release()
    // A busy runtime still holds the message back, through its own status.
    const waiting = await admit('while-active', {
      snapshot: {
        schemaVersion: 2,
        state: 'active',
        actions: { send: false, cancel: true, steer: true },
      },
    })

    expect(waiting?.mode).toBe('queued')
  } finally {
    run.done = true
    run.releaseOwnership()
    agentRuns.delete(run.key)
  }
})

test('a runtime busy outside any backend turn queues the message too', async () => {
  const admitted = await admit('wait', {
    snapshot: {
      schemaVersion: 2,
      state: 'active',
      actions: { send: false, cancel: true, steer: true },
    },
  })

  expect(admitted?.mode).toBe('queued')
  expect((await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)).toEqual(['wait'])
})

test('a send to an offline Box queues at once, even on a free session without a runtime status', async () => {
  const box = { ...conversation, claudeCodePreview: {} } as AgentConversation

  // Without the Box there is no runtime status; an ordinary send keeps the earlier admission.
  expect(await admit('plain', { conversation: box })).toBeNull()
  expect((await admit('offline', { conversation: box, runtimeOffline: true }))?.mode).toBe('queued')
  expect((await listPendingUserMessages(OWNER, SESSION)).map((item) => item.id)).toEqual([
    'offline',
  ])
})

test('a send whose runtime does not answer its status waits for it, never refused', async () => {
  const attached = { ...conversation, claudeCodePreview: {} } as AgentConversation
  const admitted = await admit('blip', {
    conversation: attached,
    snapshot: { state: 'disconnected' },
  })

  expect(admitted?.mode).toBe('queued')
  expect((await listPendingUserMessages(OWNER, SESSION)).map((item) => item.id)).toEqual(['blip'])
})

test('a send queues only for the computer its runtime resolution authorized', async () => {
  const offline = (runtimeId?: string) =>
    new AppError(409, 'runtime_offline', 'offline', runtimeId ? { runtimeId } : undefined)
  const send = (id: string, pinned?: string) => ({
    body: {
      id: SESSION,
      messages: [message(id)],
      runtimeId: 'box-b',
    },
    conversation: {
      ...conversation,
      claudeCodePreview: {},
      ...(pinned ? { runtimeId: pinned } : {}),
    } as AgentConversation,
    runOwnerUserId: OWNER,
    userId: OWNER,
    streamId: `stream-${id}`,
    readOnlyResume: false,
    clientView: [message(id)],
    context: { locale: 'en', localTools: true },
    credentialAccess: undefined,
  })

  woken.length = 0
  stamped.length = 0
  await expect(queueForOfflineComputer(new Error('boom'), send('a'))).rejects.toThrow('boom')
  // No authorized placement (a body-named Box, another team's): nothing is woken.
  const unplaced = offline()

  await expect(queueForOfflineComputer(unplaced, send('a'))).rejects.toBe(unplaced)
  expect(woken).toEqual([])
  // A computer that is not a Box has nothing to resume: it queues while its tunnel redials.
  boxOffline = false
  expect(await queueForOfflineComputer(offline('box-a'), send('laptop', 'box-a'))).toBeNull()
  boxOffline = true
  // Pinned to A, the body asking for B: A is woken and kept, B is ignored.
  expect(await queueForOfflineComputer(offline('box-a'), send('pinned', 'box-a'))).toBeNull()
  expect(woken).toEqual(['box-a', 'box-a'])
  expect(stamped).toEqual([])
  // An unpinned conversation keeps the Box chosen here for the queue to start it on.
  expect(await queueForOfflineComputer(offline('box-a'), send('unpinned'))).toBeNull()
  expect(stamped).toEqual(['box-a'])
  expect((await listPendingUserMessages(OWNER, SESSION)).map((item) => item.id)).toEqual([
    'laptop',
    'pinned',
    'unpinned',
  ])
})

test('a first message to a paused Box opens its conversation and queues, with nothing to ask', async () => {
  const opened: Record<string, unknown>[] = []
  const BOX = `local_${OWNER}_box`
  const picked = { model: 'opus' }

  installAgentDb({
    upsertConversationShell: async (shell: Record<string, unknown>) => {
      opened.push(shell)

      return { isNew: true }
    },
    agentConversations: () => ({
      findOne: async () => ({ ...conversation, runtimeId: BOX, messageCount: 0 }),
    }),
  } as never)
  const error = new AppError(409, 'runtime_offline', 'offline', { runtimeId: BOX })
  const send = {
    teamId: 'team',
    body: {
      id: SESSION,
      messages: [message('first')],
      runtimeId: BOX,
      offlineComputerPolicy: 'ask' as const,
      initialSessionConfig: picked,
    },
    conversation: null,
    runOwnerUserId: OWNER,
    userId: OWNER,
    streamId: 'stream-first',
    readOnlyResume: false,
    clientView: [message('first')],
    context: { locale: 'en', localTools: true, signedIn: true as const },
    credentialAccess: undefined,
  }

  expect(await queueForOfflineComputer(error, send)).toBeNull()
  expect(opened).toEqual([
    expect.objectContaining({ sessionId: SESSION, runtimeId: BOX, firstMessage: 'text first' }),
  ])
  const [queued] = await listPendingUserMessages(OWNER, SESSION)

  expect(queued?.id).toBe('first')
  expect(queued?.chat?.initialSessionConfig).toEqual(picked)
})

test('a capable client is offered the 24-hour wait before anything queues (MEP-796)', async () => {
  // Someone's own computer: nothing here can wake it.
  boxOffline = false
  const LOCAL = `local_${OWNER}_mac`
  const offline = new AppError(409, 'runtime_offline', 'offline', {
    runtimeId: LOCAL,
    runtimeLabel: 'Claude Code in Mac',
  })
  const ask = (id: string, extra: Record<string, unknown> = {}, pinned: string | null = LOCAL) => ({
    body: { id: SESSION, messages: [message(id)], runtimeId: LOCAL, ...extra },
    conversation: pinned
      ? ({ ...conversation, claudeCodePreview: {}, runtimeId: pinned } as AgentConversation)
      : null,
    runOwnerUserId: OWNER,
    userId: OWNER,
    streamId: `stream-${id}`,
    readOnlyResume: false,
    clientView: [message(id)],
    context: { locale: 'en', localTools: true, signedIn: true as const },
    credentialAccess: undefined,
  })

  await expect(
    queueForOfflineComputer(offline, ask('asked', { offlineComputerPolicy: 'ask' })),
  ).rejects.toMatchObject({
    code: 'computer_wait_available',
    details: {
      reason: 'computer_offline',
      runtimeId: LOCAL,
      computerName: 'Claude Code in Mac',
      maxWaitSeconds: 86_400,
      accepted: false,
    },
  })
  // A first message is offered too: waiting opens its conversation.
  await expect(
    queueForOfflineComputer(offline, ask('first', { offlineComputerPolicy: 'ask' }, null)),
  ).rejects.toMatchObject({ code: 'computer_wait_available' })
  // An ordinary send with a finished Desktop attachment is offered too.
  const withAttachment = {
    id: 'with-att',
    role: 'user' as const,
    parts: [
      { type: 'text' as const, text: 'Veja o arquivo' },
      {
        type: 'data-attachment' as const,
        data: {
          type: 'transfer-upload' as const,
          groupId: '507f1f77bcf86cd799439011',
          status: 'ready' as const,
          files: [],
        },
      },
    ],
  } as unknown as UIMessage

  await expect(
    queueForOfflineComputer(offline, {
      ...ask('with-att', { offlineComputerPolicy: 'ask' }),
      body: {
        id: SESSION,
        messages: [withAttachment],
        runtimeId: LOCAL,
        offlineComputerPolicy: 'ask',
      },
      clientView: [withAttachment],
    }),
  ).rejects.toMatchObject({ code: 'computer_wait_available' })
  // A status read that went unanswered asks the same way.
  await expect(
    admitQueueableChat({
      ...ask('blip', { offlineComputerPolicy: 'ask' }),
      snapshot: { state: 'disconnected' },
    } as never),
  ).rejects.toMatchObject({
    code: 'computer_wait_available',
    details: { reason: 'runtime_disconnected' },
  })
  expect(await listPendingUserMessages(OWNER, SESSION)).toEqual([])
  // Without the policy, or from a client that is not the signed-in app, it queues as before.
  expect(await queueForOfflineComputer(offline, ask('plain'))).toBeNull()
  const unsigned = ask('unsigned', { offlineComputerPolicy: 'ask' })

  expect(
    await queueForOfflineComputer(offline, {
      ...unsigned,
      context: { locale: 'en', localTools: true },
    }),
  ).toBeNull()
  const queued = await listPendingUserMessages(OWNER, SESSION)

  expect(queued.map((item) => item.id)).toEqual(['plain', 'unsigned'])
  // Each queued send carries its durable place in the session's order.
  expect(queued[0]!.queueSequence! < queued[1]!.queueSequence!).toBe(true)
})

test('an agent message waits behind a person who sent first, even on a free session', async () => {
  const done = busy()

  await admit('first')
  done()
  const thread = buildPendingUserMessage({ renderedText: 'CI passed', source: 'agent.thread' })
  const outcome = await claimAgentRunOrEnqueue({
    userId: OWNER,
    sessionId: SESSION,
    message: thread,
  })

  expect(outcome.mode).toBe('queued')
  expect((await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)).toEqual([
    'first',
    thread.id,
  ])
})

test('everyone in the conversation sees the queue; only the sender takes a message back', async () => {
  await enqueuePendingUserMessage(OWNER, SESSION, {
    ...buildPendingUserMessage({ renderedText: 'mine', source: 'app', actorUserId: OWNER }),
    id: 'mine',
  })
  caller = TEAMMATE
  const listed = (await (await request(`/conversations/${SESSION}/queue`)).json()) as {
    messages: { id: string; mine: boolean }[]
  }

  expect(listed.messages).toMatchObject([{ id: 'mine', mine: false }])
  expect((await request(`/conversations/${SESSION}/queue/mine`, 'DELETE')).status).toBe(403)
  caller = OWNER
  expect((await request(`/conversations/${SESSION}/queue/mine`, 'DELETE')).status).toBe(200)
  expect(await listPendingUserMessages(OWNER, SESSION)).toEqual([])
  expect((await request(`/conversations/${SESSION}/queue/mine`, 'DELETE')).status).toBe(404)
})

test('taking a message back starts what waited behind it', async () => {
  const mine = {
    ...buildPendingUserMessage({ renderedText: 'mine', source: 'app', actorUserId: OWNER }),
    id: 'mine',
  }
  const behind = buildPendingUserMessage({ renderedText: 'CI passed', source: 'agent.thread' })

  await enqueuePendingUserMessage(OWNER, SESSION, mine)
  await enqueuePendingUserMessage(OWNER, SESSION, behind)
  const started = new Promise<unknown[]>((resolve) => {
    installQueuedTurnStarter(async (...args) => {
      resolve(args)
    })
  })

  try {
    expect((await request(`/conversations/${SESSION}/queue/mine`, 'DELETE')).status).toBe(200)
    // Nothing was let go: a retry already scheduled would keep its time.
    expect(await started).toEqual([OWNER, SESSION, false])
  } finally {
    installQueuedTurnStarter(null)
    await clearPendingUserMessages(OWNER, SESSION)
  }
})

test('a sender moves their own waiting messages within the places they hold', async () => {
  const sent = (id: string, actorUserId: string, source = 'app') =>
    enqueuePendingUserMessage(OWNER, SESSION, {
      ...buildPendingUserMessage({ renderedText: id, source, actorUserId }),
      id,
    })
  const order = (ids: string[]) =>
    app.request(`/agent/conversations/${SESSION}/queue/order`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    })
  const ids = async () => (await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)

  await sent('a1', OWNER)
  await sent('b', TEAMMATE)
  await sent('a2', OWNER, 'mcp')
  await sent('a3', OWNER)

  // The teammate's message keeps its place between them, and the new first one may run.
  const started = new Promise<unknown[]>((resolve) => {
    installQueuedTurnStarter(async (...args) => {
      resolve(args)
    })
  })

  expect((await order(['a3', 'a1'])).status).toBe(200)
  expect(await started).toEqual([OWNER, SESSION, false])
  installQueuedTurnStarter(null)
  expect(await ids()).toEqual(['a3', 'b', 'a2', 'a1'])
  expect((await order(['a1', 'a2', 'a3'])).status).toBe(200)
  expect(await ids()).toEqual(['a1', 'b', 'a2', 'a3'])

  // Only the sender moves a message, and only one that still waits.
  expect((await order(['b', 'a1'])).status).toBe(403)
  caller = TEAMMATE
  expect((await order(['a3', 'a1'])).status).toBe(403)
  caller = OWNER
  expect((await order(['gone', 'a1'])).status).toBe(404)
  expect((await order(['a1', 'a1'])).status).toBe(400)
  expect((await order([])).status).toBe(400)
  expect(await ids()).toEqual(['a1', 'b', 'a2', 'a3'])

  // A turn that takes one first wins; the order stays as it was.
  await removePendingUserMessage(OWNER, SESSION, 'a1')
  expect((await order(['a3', 'a1'])).status).toBe(404)
  expect(await ids()).toEqual(['b', 'a2', 'a3'])
})

test('a queued send whose turn runs cannot be moved', async () => {
  await enqueuePendingUserMessage(OWNER, SESSION, {
    ...buildPendingUserMessage({ renderedText: 'running', source: 'app', actorUserId: OWNER }),
    id: 'running',
    chat: { streamId: 'stream-busy' } as PendingUserMessage['chat'],
  })
  await enqueuePendingUserMessage(OWNER, SESSION, {
    ...buildPendingUserMessage({ renderedText: 'next', source: 'app', actorUserId: OWNER }),
    id: 'next',
  })
  const done = busy()

  try {
    for (const ids of [
      ['next', 'running'],
      ['running', 'next'],
    ]) {
      const response = await app.request(`/agent/conversations/${SESSION}/queue/order`, {
        method: 'PUT',
        headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ error: { code: 'started' } })
    }
  } finally {
    done()
  }
  expect((await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)).toEqual([
    'running',
    'next',
  ])
})

test('the queue says it is held by the usage limit, with the reset only when known', async () => {
  const head = buildPendingUserMessage({ renderedText: 'later', source: 'app', actorUserId: OWNER })
  const held = async (usageHold?: PendingUserMessage['usageHold']) => {
    await clearPendingUserMessages(OWNER, SESSION)
    await enqueuePendingUserMessage(OWNER, SESSION, { ...head, usageHold })
    const listed = await request(`/conversations/${SESSION}/queue`)

    return ((await listed.json()) as { held?: unknown }).held
  }
  const until = new Date(Date.now() + 3_600_000).toISOString()

  expect(await held()).toBeUndefined()
  expect(await held({ until })).toEqual({ reason: 'usage_limit', until })
  expect(await held({})).toEqual({ reason: 'usage_limit' })
  expect(await held({ until: new Date(0).toISOString() })).toBeUndefined()
})

test('the queue says its computer has no free memory, apart from the usage hold older apps read', async () => {
  const head = buildPendingUserMessage({ renderedText: 'later', source: 'app', actorUserId: OWNER })

  await enqueuePendingUserMessage(OWNER, SESSION, { ...head, memoryHold: true })
  const listed = (await (await request(`/conversations/${SESSION}/queue`)).json()) as object

  expect(listed).toMatchObject({ memoryHeld: true })
  expect(listed).not.toHaveProperty('held')
})

// A phone send that lands while an agent.thread turn holds the session waits in
// the server queue, in order, around agent messages. Admitted on the runtime
// status alone, the runtime refused it, and it was lost once the app stopped
// resending.
test('a phone send while an agent message runs is queued in order, never refused', async () => {
  const done = busy()
  const phone = (id: string) => ({
    body: { id: SESSION, messages: [message(id)] },
    clientView: [message(id)],
  })
  const thread = buildPendingUserMessage({ renderedText: 'CI passed', source: 'agent.thread' })

  try {
    expect((await admit('first', phone('first')))?.mode).toBe('queued')
    // A resent copy of a waiting message is that message, not a second one.
    expect((await admit('first', phone('first')))?.mode).toBe('queued')
    const outcome = await claimAgentRunOrEnqueue({
      userId: OWNER,
      sessionId: SESSION,
      message: thread,
    })

    expect(outcome.mode).toBe('queued')
    expect((await admit('second', phone('second')))?.mode).toBe('queued')
  } finally {
    done()
  }
  // A free session still lets nothing overtake what waits.
  expect((await admit('third', phone('third')))?.mode).toBe('queued')
  expect((await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)).toEqual([
    'first',
    thread.id,
    'second',
    'third',
  ])
})

test('a queued send ends cleanly for a phone that reads only an event stream', async () => {
  const desktop = queuedChatReply(
    { id: SESSION, messages: [], clientCapabilities: { serverQueue: true } },
    { status: 'queued', streamId: 'stream-d' },
  )

  expect(desktop.status).toBe(202)
  expect(await desktop.json()).toEqual({ status: 'queued', streamId: 'stream-d' })
  // An error frame would offer Retry, which resends under a new id.
  const phone = queuedChatReply(
    { id: SESSION, messages: [] },
    { status: 'queued', streamId: 'stream-p' },
  )

  expect(phone.status).toBe(200)
  expect(phone.headers.get('content-type')).toStartWith('text/event-stream')
  expect(await phone.text()).toBe('data: {"type":"atlas-stream-done"}\n\n')
})

test('a phone waiting on an offline Box or an approval gets the same clean end', async () => {
  const reply = { status: 'queued' as const, streamId: 'stream-o', message: 'Waiting for the Box' }
  const desktop = queuedChatReply(
    { id: SESSION, messages: [], clientCapabilities: { serverQueue: true } },
    reply,
  )

  expect(desktop.status).toBe(202)
  expect(await desktop.json()).toEqual(reply)
  const phone = queuedChatReply({ id: SESSION, messages: [] }, reply)

  expect(phone.headers.get('content-type')).toStartWith('text/event-stream')
  expect(await phone.text()).toBe('data: {"type":"atlas-stream-done"}\n\n')
})

test('a message with inline photos waits like any other, as a direct send would take it', async () => {
  const done = busy()
  const photo: UIMessage = {
    id: 'photo',
    role: 'user',
    parts: [
      { type: 'text', text: 'what is this' },
      {
        type: 'file',
        mediaType: 'image/jpeg',
        url: `data:image/jpeg;base64,${'A'.repeat(600_000)}`,
      },
    ],
  }

  try {
    expect((await admit('photo', { clientView: [photo] }))?.mode).toBe('queued')
  } finally {
    done()
  }
  expect((await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)).toEqual(['photo'])
})

test('a message larger than a stored message can be is refused before it waits', async () => {
  const huge: UIMessage = {
    id: 'huge',
    role: 'user',
    parts: [{ type: 'text', text: 'A'.repeat(12_000_001) }],
  }

  await expect(admit('huge', { clientView: [huge] })).rejects.toMatchObject({
    code: 'message_too_large',
  })
  expect(await listPendingUserMessages(OWNER, SESSION)).toEqual([])
})

test('a message id that could match another message is refused', async () => {
  const id = 'x|victim'

  await expect(
    admit(id, {
      clientView: [message(id)],
      body: { id: SESSION, messages: [message(id)] },
    }),
  ).rejects.toMatchObject({ status: 400 })
})

test('a refused start of a queued message tells the client it waits, not that it was refused', () => {
  const refused = refusal('Responding…')
  const queued = queuedRefusal(refused, true) as Error

  expect(queued).toMatchObject({ code: 'message_queued', cause: refused })
  // Nothing was queued: the refusal stands, so the client knows to send again.
  expect(queuedRefusal(refused, false)).toBe(refused)
})

async function settled(predicate: () => boolean) {
  for (let attempt = 0; attempt < 50 && !predicate(); attempt++) await Bun.sleep(2)
  expect(predicate()).toBe(true)
}

test('a requeued turn avoids attempt 1’s finished stream and keeps queue routes in sync', async () => {
  const firstInput = message('retry-msg')
  const secondInput = message('waiting-behind')
  const burnedStreamId = 'stream-burned'
  const firstItem = {
    ...buildPendingUserMessage({ renderedText: 'first', source: 'app' }),
    id: firstInput.id,
    actorUserId: OWNER,
    chat: { streamId: burnedStreamId, message: firstInput, locale: 'en', localTools: true },
  }
  const secondItem = {
    ...buildPendingUserMessage({ renderedText: 'second', source: 'app' }),
    id: secondInput.id,
    actorUserId: OWNER,
    chat: { streamId: 'stream-second', message: secondInput, locale: 'en', localTools: true },
  }

  // Attempt 1 runs on pod 1 under `stream-burned`, gets refused, and leaves a
  // finished `message_queued` + `atlas-stream-done` run in pod 1's `agentRuns`.
  const attempt1 = createAgentRun(OWNER, SESSION, burnedStreamId)
  let retryStreamId: string | undefined
  let finishAttempt2: (() => void) | undefined

  registerAgentRun(attempt1)
  try {
    appendAgentRunError(attempt1, queuedRefusal(refusal('Loading the session…'), true))
    appendAgentRunDone(attempt1)
    finishAgentRun(attempt1)
    expect(
      agentRuns.get(`${OWNER}:${burnedStreamId}`)?.frames.some((f) => f.includes('message_queued')),
    ).toBe(true)

    await enqueuePendingUserMessage(OWNER, SESSION, firstItem)
    await enqueuePendingUserMessage(OWNER, SESSION, secondItem)
    await requeueTurnQueue(OWNER, SESSION, [], firstItem, { waiting: true })

    // Queue listing reflects the requeued item's stream id; looking it up on pod 1
    // must NOT hit attempt 1's stale finished `message_queued` run.
    const listedRes = await request(`/conversations/${SESSION}/queue`)

    expect(listedRes.status).toBe(200)
    const listed = (await listedRes.json()) as { messages: { id: string; streamId?: string }[] }

    retryStreamId = listed.messages[0]?.streamId
    expect(retryStreamId).toBeDefined()
    expect(agentRuns.get(`${OWNER}:${retryStreamId}`)).toBeUndefined()

    const [requeuedHead] = await listPendingUserMessages(OWNER, SESSION)
    const attempt2Hold = new Promise<void>((resolve) => {
      finishAttempt2 = resolve
    })
    let attempt2Started = false
    let released = 0

    installAgentDb({
      agentMessages: () => ({ findOne: () => Promise.resolve(null) }),
      getConversationWithMessages: async () => ({ conversation, messages: [] }),
    })
    installAgentTranscript({
      persistAcceptedConversationTurn: async () => ({ isNew: false }),
    })
    installPreviewRuntime({
      resolveConversationChatRuntime: async () => ({
        runtime: 'claude-code',
        endpoint: { url: 'wss://openab.local/acp', authKey: 'k' },
      }),
    })
    installPreviewTurn({
      runClaudeCodePreviewChatTurn: async (args) => {
        appendAgentRunFrame(args.run, 'data: {"type":"text-delta","delta":"attempt-2"}\n\n')
        attempt2Started = true
        await attempt2Hold
      },
    })

    await launchQueuedChatTurn(
      conversation,
      requeuedHead as PendingUserMessage & { chat: NonNullable<PendingUserMessage['chat']> },
      () => {
        released++
      },
    )
    await settled(() => attempt2Started)

    // Attempt 2 runs on the queue item's stream id with its own live frames, and
    // the reorder guard (`PUT /queue/order`) still recognizes it as started.
    const running = agentRuns.get(`${OWNER}:${retryStreamId}`)

    expect(running?.frames.some((frame) => frame.includes('attempt-2'))).toBe(true)
    expect(running?.frames.some((frame) => frame.includes('message_queued'))).toBe(false)

    const reorderRes = await app.request(`/agent/conversations/${SESSION}/queue/order`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [secondItem.id, firstItem.id] }),
    })

    expect(reorderRes.status).toBe(409)
    expect(await reorderRes.json()).toMatchObject({ error: { code: 'started' } })

    finishAttempt2?.()
    await settled(() => released === 1)
  } finally {
    finishAttempt2?.()
    agentRuns.delete(attempt1.key)
    if (retryStreamId) agentRuns.delete(`${OWNER}:${retryStreamId}`)
    installAgentDb()
    installAgentTranscript()
    installPreviewRuntime()
    installPreviewTurn()
  }
})

test('the run record of a queued turn names who sent it', async () => {
  const input = message('named-input')
  const item = {
    ...buildPendingUserMessage({ renderedText: 'named', source: 'app' }),
    id: input.id,
    actorUserId: OWNER,
    chat: { streamId: 'stream-named', message: input, locale: 'en', localTools: true },
  }
  let record: string | undefined
  let released = false

  installAgentDb({
    agentMessages: () => ({ findOne: () => Promise.resolve(null) }),
    getConversationWithMessages: async () => ({ conversation, messages: [] }),
  })
  installAgentTranscript({ persistAcceptedConversationTurn: async () => ({ isNew: false }) })
  installPreviewRuntime({
    resolveConversationChatRuntime: async () => ({
      runtime: 'claude-code',
      endpoint: { url: 'wss://openab.local/acp', authKey: 'k' },
    }),
  })
  installPreviewTurn({
    runClaudeCodePreviewChatTurn: async ({ run }) => {
      record = await run.trace?.chatSpan?.export()
    },
  })
  try {
    await launchQueuedChatTurn(conversation, item, () => {
      released = true
    })
    await settled(() => released)
    expect(traceParent(record)?.metadata).toMatchObject({ userId: OWNER, teamId: 'team' })
  } finally {
    agentRuns.delete(`${OWNER}:stream-named`)
    installAgentDb()
    installAgentTranscript()
    installPreviewRuntime()
    installPreviewTurn()
  }
})

test('a persisted input from an explicitly refused attempt still reaches the retry handoff', async () => {
  const reachedHistory = new Error('retry reached server history')
  let historyReads = 0
  let released = 0

  installAgentDb({
    agentMessages: () => ({ findOne: () => Promise.resolve({ _id: 'persisted-input' }) }),
    getConversationWithMessages: () => {
      historyReads++
      // Stop before runtime access: the persisted-input guard is the boundary under test.

      return Promise.reject(reachedHistory)
    },
  })
  const input = message('refused-input')
  const item = {
    ...buildPendingUserMessage({ renderedText: 'Check the example.', source: 'app' }),
    id: input.id,
    attempts: 1,
    chat: { streamId: 'retry-stream', message: input, locale: 'en', localTools: true },
  }

  await expect(
    launchQueuedChatTurn(conversation, item, () => {
      released++
    }),
  ).rejects.toBe(reachedHistory)
  expect(historyReads).toBe(1)
  expect(released).toBe(0)
})

test('an ordinary duplicate persisted input still releases its claim without launching again', async () => {
  let released = 0
  let historyReads = 0

  installAgentDb({
    agentMessages: () => ({ findOne: () => Promise.resolve({ _id: 'persisted-input' }) }),
    getConversationWithMessages: () => {
      historyReads++

      return Promise.reject(new Error('a duplicate must not reach runtime preparation'))
    },
  })
  const input = message('duplicate-input')
  const item = {
    ...buildPendingUserMessage({ renderedText: 'Check the example.', source: 'app' }),
    id: input.id,
    chat: { streamId: 'duplicate-stream', message: input, locale: 'en', localTools: true },
  }

  await launchQueuedChatTurn(conversation, item, () => {
    released++
  })
  expect(released).toBe(1)
  expect(historyReads).toBe(0)
})

test('a queued phone message keeps that its sender draws the secure input card', () => {
  const c = { req: { header: () => {} } } as unknown as Parameters<typeof queuedChatContext>[0]
  const phone = { clientCapabilities: { localTools: false, secretCard: true } }

  expect(queuedChatContext(c, 'en', phone, undefined)).toMatchObject({
    localTools: false,
    secretCard: true,
  })
  expect(queuedChatContext(c, 'en', {}, undefined)).not.toHaveProperty('secretCard')
  const chat = { streamId: 'stream-p', message: message('queued-phone'), locale: 'en' }

  expect(
    queuedChatBody('conv-1', 'team-1', { ...chat, localTools: false, secretCard: true })
      .clientCapabilities,
  ).toEqual({ localTools: false, secretCard: true })
})

test('a queued answer keeps the question it names and is admitted naming it', () => {
  const c = { req: { header: () => {} } } as unknown as Parameters<typeof queuedChatContext>[0]
  const context = queuedChatContext(
    c,
    'en',
    {
      clientCapabilities: { localTools: true },
      decisionReplyTo: 'nuphos-q1',
    },
    undefined,
  )

  expect(context).toMatchObject({ decisionReplyTo: 'nuphos-q1' })
  // An id the resolve route would refuse is not carried at all.
  expect(
    queuedChatContext(c, 'en', { decisionReplyTo: 'x'.repeat(201) }, undefined),
  ).not.toHaveProperty('decisionReplyTo')
  const input = message('queued-answer')
  const body = queuedChatBody('conv-1', 'team-1', {
    streamId: 'stream-q',
    message: input,
    locale: 'en',
    localTools: true,
    decisionReplyTo: 'nuphos-q1',
  })

  expect(body).toMatchObject({
    id: 'conv-1',
    decisionReplyTo: 'nuphos-q1',
  })
  expect(
    queuedChatBody('conv-1', 'team-1', {
      streamId: 's',
      message: input,
      locale: 'en',
      localTools: true,
    }),
  ).not.toHaveProperty('decisionReplyTo')
})

test('a send while someone is asked to sign the agent in waits for them, named', async () => {
  const asked = {
    ...conversation,
    runtimeId: 'managed-1',
    signInRequest: {
      runtimeId: 'managed-1',
      requesterId: TEAMMATE,
      requesterName: 'Shant',
      askedUserIds: [OWNER],
      askedName: 'Bryan',
      askedAt: new Date(),
    },
  }
  const args = (conversationArg: AgentConversation) => ({
    body: { id: SESSION, messages: [message('held')] },
    conversation: conversationArg,
    runOwnerUserId: OWNER,
    userId: TEAMMATE,
    streamId: 'stream-held',
    readOnlyResume: false,
    clientView: [message('held')],
    context: { locale: 'en', localTools: true },
    credentialAccess: undefined,
  })

  expect(await queueForSignIn(args(conversation))).toBeUndefined()
  expect(await queueForSignIn(args(asked))).toEqual({
    waiting: 'sign_in',
    message: 'Waiting for Bryan to sign in. Your message is sent once they do.',
    askedName: 'Bryan',
  })
  const [held] = await listPendingUserMessages(OWNER, SESSION)

  // It runs later as the teammate's own message.
  expect(held).toMatchObject({
    id: 'held',
    actorUserId: TEAMMATE,
    chat: { streamId: 'stream-held' },
  })
})

function asked(status: 'open' | 'answered' | 'dismissed') {
  const request = {
    id: 'q1',
    category: 'preference',
    question: 'Public?',
    askedAt: new Date(),
    status,
  }

  return { ...conversation, inputRequests: [request] } as AgentConversation
}

const answer = (id: string, status: 'open' | 'answered' | 'dismissed' = 'open') =>
  admit(id, {
    conversation: asked(status),
    context: { locale: 'en', localTools: true, decisionReplyTo: 'q1' },
  })

test('a question takes one answer: a repeated click or another option is refused', async () => {
  const done = busy()

  try {
    expect(await answer('keep-public')).toEqual({ mode: 'queued' })
    // The queued answer holds the question: the Inbox stops asking now, not when the turn runs.
    expect([...(await answeringIds(asked('open')))]).toEqual(['q1'])
    // The same message sent again is the same answer, not a second one.
    expect(await answer('keep-public')).toEqual({ mode: 'queued' })
    await expect(answer('make-private')).rejects.toMatchObject({
      status: 409,
      code: 'decision_already_answered',
    })
    expect((await listPendingUserMessages(OWNER, SESSION)).map((m) => m.id)).toEqual([
      'keep-public',
    ])
    // A plain message is never refused for it.
    expect(await admit('plain', { conversation: asked('open') })).toEqual({ mode: 'queued' })
  } finally {
    done()
  }
})

test('an answer taken back, or never queued, leaves its question answerable', async () => {
  const done = busy()

  try {
    expect(await answer('keep-public')).toEqual({ mode: 'queued' })
    await removePendingUserMessage(OWNER, SESSION, 'keep-public')
    expect(await answeringIds(asked('open'))).toEqual(new Set())
    expect(await answer('make-private')).toEqual({ mode: 'queued' })
  } finally {
    done()
  }
})

test('an answer to a question this conversation does not list, or no longer lists, is left to the turn', async () => {
  const done = busy()

  try {
    expect(
      await admit('older-card', {
        context: { locale: 'en', localTools: true, decisionReplyTo: 'not-listed' },
      }),
    ).toEqual({ mode: 'queued' })
  } finally {
    done()
  }
})

test('queued messages keep the selection from the sending tab', () => {
  const canvasContext = JSON.stringify({ kind: 'map', diagramId: 'one', viewId: 'work' })
  const c = {
    req: { header: (key: string) => (key === 'X-Atlas-Canvas' ? canvasContext : undefined) },
  } as unknown as Parameters<typeof queuedChatContext>[0]

  expect(queuedChatContext(c, 'pt-BR', {}, undefined).canvasContext).toBe(canvasContext)
})

test('a typed message that leaves the queue drops what Skyberga had left in the chat', async () => {
  const startsQuestionChain = ['a'.repeat(64)]
  const launched: unknown[] = []
  const stop = spyOn(skybergaStop, 'stopSkybergaSteps').mockResolvedValue()
  const queued = (name: string, composer: boolean, filesOnly = false) => {
    const input = message(name)

    if (composer)
      input.metadata = {
        version: 1,
        sender: { type: 'user', id: OWNER, displayName: 'Owner' },
        source: 'nuphos',
        sentAt: new Date().toISOString(),
        startsQuestionChain,
      }

    return {
      ...buildPendingUserMessage({ renderedText: name, source: 'app' }),
      id: input.id,
      actorUserId: OWNER,
      chat: {
        streamId: `stream-${name}`,
        message: input,
        locale: 'en' as const,
        localTools: true,
        ...(composer && { composer, signedIn: true as const }),
        ...(filesOnly && { filesOnly: true as const }),
      },
    }
  }

  installAgentDb({
    agentMessages: () => ({ findOne: () => Promise.resolve(null) }),
    getConversationWithMessages: async () => ({ conversation, messages: [] }),
  })
  installAgentTranscript({ persistAcceptedConversationTurn: async () => ({ isNew: false }) })
  installPreviewRuntime({
    resolveConversationChatRuntime: async () => ({
      runtime: 'claude-code',
      endpoint: { url: 'wss://openab.local/acp', authKey: 'k' },
    }),
  })
  installPreviewTurn({
    runClaudeCodePreviewChatTurn: async (args) => {
      launched.push({ metadata: args.messages.at(-1)?.metadata, signedIn: args.signedIn })
    },
  })
  try {
    for (const item of [
      queued('typed-input', true),
      queued('crop-input', false, true),
      queued('other-input', false),
    ]) {
      let released = false

      await launchQueuedChatTurn(conversation, item, () => {
        released = true
      })
      await settled(() => released)
    }
    expect(stop.mock.calls).toEqual([[conversation], [conversation]])
    expect(launched[0]).toMatchObject({ metadata: { startsQuestionChain } })
    expect(launched[0]).not.toHaveProperty('signedIn', true)
  } finally {
    stop.mockRestore()
    agentRuns.delete(`${OWNER}:stream-crop-input`)
    agentRuns.delete(`${OWNER}:stream-typed-input`)
    agentRuns.delete(`${OWNER}:stream-other-input`)
    installAgentDb()
    installAgentTranscript()
    installPreviewRuntime()
    installPreviewTurn()
  }
})
