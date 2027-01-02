// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { Redis } from 'ioredis'

import { config } from '@/config'
import { buildPendingUserMessage, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import {
  listPendingUserMessages,
  queueHead,
  takePendingUserMessages,
} from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { installQueuedTurnStarter, sessionReleased } from '@/lib/agent/session-released'
import { AppError, errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useConversationComputer } from '@/lib/test/doubles/conversation-computer'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'
import {
  claimQueued,
  settleStaleClaims,
  STEER_CLAIM_MS,
  sweepStaleClaims,
} from '@/mexerica/steer-claim-store'

import { agent } from './router'

useReservedBoundary(noReservedBots)
const held = {
  _id: 'wait-1',
  messageId: 'held-1',
  status: 'expired',
  item: { renderedText: 'did not run' },
  expiresAt: new Date(),
}
const found = {
  sort: () => found,
  limit: () => found,
  toArray: async () => [held],
}

useDb({
  db: () => ({
    collection: () => ({
      find: () => found,
      findOne: async () => null,
      updateOne: async () => ({ matchedCount: 1, modifiedCount: 1 }),
    }),
  }),
})

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const userId = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const conversation = { sessionId: 'flow-1', userId, teamId, title: 'Chat' }
// With TEST_REDIS_URL (CI sets it) the queue runs on its real Redis Lua scripts.
const redis = process.env.TEST_REDIS_URL ? new Redis(process.env.TEST_REDIS_URL) : null
const redisWasEnabled = config.redis.enabled
const queueKey = `atlas:agentrun-pending:${userId}:flow-1`
const started: string[] = []
let turnRunning = true
const steered: string[] = []
let caller: 'person' | 'agent' | 'run' = 'person'
// Holds the runtime's answer, as a slow tunnel does, until the test lets it through.
let inFlight: Promise<void> | null = null
// The runtime takes the steer, but its answer never comes back.
let answerLost = false

useRedis({
  withRedis: (async (op: (client: unknown) => unknown) => (redis ? op(redis) : null)) as never,
  claimRun: async () => true,
})
useIdentity({
  authenticateToken: async () => ({
    user: { id: userId },
    ...(caller === 'run' ? { agentRun: true } : {}),
    ...(caller === 'agent' ? { cliToken: { id: 'tok-1', kind: 'agent', name: 'Bot' } } : {}),
  }),
  getTeamMembership: async () => ({ role: 'MEMBER' }),
})
useAgentDb({ getReadableConversation: async () => conversation })
useConversationComputer({ canReplyIn: async () => true })
// The backend's record of the running turn, which the sender started.
useAgentRunStore({
  getActiveAgentRunForSession: async () => ({
    streamId: 'running',
    startedAt: null,
    actorUserId: userId,
    runtimeOwned: false,
  }),
})
useSessionExecutionState({
  conversationExecutionState: async () => ({ state: 'active', actions: { steer: true } }),
  steerConversationRuntime: async (_conversation: unknown, steer: { text: string }) => {
    await inFlight
    if (!turnRunning) throw new AppError(409, 'runtime_steering_unavailable', 'No running turn')
    steered.push(steer.text)
    if (answerLost) throw new Error('socket closed')

    return steer.text
  },
})

beforeAll(async () => {
  config.redis.enabled = redis !== null
  await redis?.del(queueKey)
  // The next turn takes what waits at the queue's head, as a turn does.
  installQueuedTurnStarter(async (owner, sessionId) => {
    const head = queueHead(await listPendingUserMessages(owner, sessionId), owner)

    for (const message of await takePendingUserMessages(owner, sessionId, head))
      started.push(message.renderedText)
  })
})

afterAll(async () => {
  installQueuedTurnStarter(startQueuedTurn)
  config.redis.enabled = redisWasEnabled
  await redis?.del(queueKey)
  redis?.disconnect()
})

const app = new Hono().route('/agent', agent).onError(errorHandler)
const sendNow = (text: string, queuedId: string) =>
  app.request(`/agent/conversations/flow-1/steer?teamId=${teamId}`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify({ text, queuedId }),
  })
const wait = async (text: string) => {
  const message = buildPendingUserMessage({
    renderedText: text,
    source: 'app',
    actorUserId: userId,
  })

  await enqueuePendingUserMessage(userId, 'flow-1', message)

  return message.id
}
const waiting = async () =>
  (await listPendingUserMessages(userId, 'flow-1')).map((message) => message.renderedText)

// The real route, queue and pending-message store; only the runtime's answer is staged.
test('send now during a running turn steers once and leaves the queue', async () => {
  const id = await wait('during the turn')

  expect((await sendNow('during the turn', id)).status).toBe(200)
  expect(steered).toEqual(['during the turn'])
  expect(await waiting()).toEqual([])
})

test('a waiting message joins the running turn only for the person who sent it', async () => {
  const id = await wait('stays as written')

  for (const by of ['agent', 'run'] as const) {
    caller = by
    const res = await sendNow('other words', id)

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: { code: 'not_sender' } })
    expect(await waiting()).toEqual(['stays as written'])
  }
  caller = 'person'
  expect(steered).toEqual(['during the turn'])
  await takePendingUserMessages(userId, 'flow-1', await listPendingUserMessages(userId, 'flow-1'))
})

test('a held message that did not run is offered as a draft only to its person', async () => {
  const recovery = async () => {
    const res = await app.request(`/agent/conversations/flow-1/queue?teamId=${teamId}`, {
      headers: { authorization: 'Bearer test-token' },
    })

    expect(res.status).toBe(200)

    return ((await res.json()) as { computerWaitRecovery?: unknown[] }).computerWaitRecovery
  }

  expect(await recovery()).toMatchObject([{ waitId: 'wait-1', text: 'did not run' }])
  for (const by of ['agent', 'run'] as const) {
    caller = by
    expect(await recovery()).toBeUndefined()
  }
  caller = 'person'
})

test('send now after the turn ended is refused and the message stays queued once', async () => {
  turnRunning = false
  const id = await wait('after the turn')
  const res = await sendNow('after the turn', id)

  expect(res.status).toBe(409)
  expect(steered).toEqual(['during the turn'])
  expect(await waiting()).toEqual(['after the turn'])
  // The turn's release starts it as the next turn; a second release finds nothing left.
  sessionReleased(userId, 'flow-1')
  const deadline = Date.now() + 5_000

  while (started.length === 0 && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 10))
  sessionReleased(userId, 'flow-1')
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(started).toEqual(['after the turn'])
  expect(await waiting()).toEqual([])
})

const settleRelease = async () => {
  sessionReleased(userId, 'flow-1')
  await new Promise((resolve) => setTimeout(resolve, 100))
}

test('a turn that ends while the runtime accepts the steer never also runs the message', async () => {
  turnRunning = true
  started.length = 0
  let accept = () => {}

  inFlight = new Promise((resolve) => {
    accept = resolve
  })
  const id = await wait('accepted at the end')
  const sending = sendNow('accepted at the end', id)

  await new Promise((resolve) => setTimeout(resolve, 20))
  // The turn ends now: the queue looks for its next message and finds none.
  expect(await waiting()).toEqual([])
  await settleRelease()
  expect(started).toEqual([])
  accept()
  inFlight = null
  expect((await sending).status).toBe(200)
  expect(steered.at(-1)).toBe('accepted at the end')
  await settleRelease()
  expect(started).toEqual([])
  expect(await waiting()).toEqual([])
})

test('a steer the ended turn refuses puts the message back first, and it runs once', async () => {
  started.length = 0
  let answer = () => {}

  inFlight = new Promise((resolve) => {
    answer = resolve
  })
  const first = await wait('refused at the end')
  const sending = sendNow('refused at the end', first)

  await new Promise((resolve) => setTimeout(resolve, 20))
  await wait('sent after it')
  turnRunning = false
  answer()
  inFlight = null
  expect((await sending).status).toBe(409)
  expect(await waiting()).toEqual(['refused at the end', 'sent after it'])
  await settleRelease()
  await settleRelease()
  expect(started.filter((text) => text === 'refused at the end')).toEqual(['refused at the end'])
  turnRunning = true
})

test('a reservation nobody settled goes back to the queue, unless its steer is on record', async () => {
  started.length = 0
  await redis?.del(queueKey)
  const lost = await wait('reserved and lost')
  const delivered = await wait('reserved and delivered')

  await claimQueued(userId, 'flow-1', lost, 'gone-1', 'steer-lost')
  await claimQueued(userId, 'flow-1', delivered, 'gone-2', 'steer-delivered')
  expect(await waiting()).toEqual([])
  const onRecord = async (_userId: string, _sessionId: string, steerId: string) =>
    steerId === 'steer-delivered'

  expect(await settleStaleClaims(userId, 'flow-1', Date.now(), onRecord)).toEqual({
    back: 0,
    held: true,
  })
  const later = Date.now() + STEER_CLAIM_MS + 1

  await sweepStaleClaims(later, onRecord)
  expect(await waiting()).toEqual(['reserved and lost'])
})

const lostAnswer = async (text: string, onRecord: boolean) => {
  await takePendingUserMessages(userId, 'flow-1', await listPendingUserMessages(userId, 'flow-1'))
  started.length = 0
  answerLost = true
  const id = await wait(text)

  expect((await sendNow(text, id)).status).toBe(500)
  answerLost = false
  expect(steered.at(-1)).toBe(text)
  // Delivered or not, nobody knows yet: it stays reserved, and the queue runs nothing.
  expect(await waiting()).toEqual([])
  await settleRelease()
  expect(started).toEqual([])
  const later = Date.now() + STEER_CLAIM_MS + 1
  const record = async () => onRecord

  await sweepStaleClaims(later, record)
  await settleRelease()
  await settleRelease()
}

test('a steer whose answer was lost, with its receipt on record, never runs again', async () => {
  await lostAnswer('lost but delivered', true)
  expect(started).toEqual([])
  expect(await waiting()).toEqual([])
})

test('a steer whose answer was lost, with no receipt, waits out its reservation and runs once', async () => {
  await lostAnswer('lost and not delivered', false)
  expect(started).toEqual(['lost and not delivered'])
  expect(await waiting()).toEqual([])
})
