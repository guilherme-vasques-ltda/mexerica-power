// Its sender moves a message while its turn starts: real launch, hand-off and requeue, against a real
// Redis and a real MongoDB; only the agent is simulated. Runs when TEST_REDIS_URL and
// TEST_MONGODB_URI are set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import Redis from 'ioredis'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import {
  buildPendingUserMessage,
  enqueuePendingUserMessage,
  pendingKey,
  QUEUED_SESSIONS_KEY,
} from '@/lib/agent/pending-messages'
import { reorderEpochKey } from '@/lib/agent/pending-replace'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { installQueuedTurnStarter, sessionReleased } from '@/lib/agent/session-released'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { queuedRefusal, refusal } from '@/lib/claude-code-preview/runtime-refusal'
import { closeDb, connectDb } from '@/lib/db'
import { useChatPreviewTurn } from '@/lib/test/doubles/chat-preview-turn'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useRedis } from '@/lib/test/doubles/redis'
import { reorderOwnQueued } from '@/mexerica/message-queue-store'
import { createPreviewRunState, queuedHandOff } from '@/routes/agent/chat-preview-run'
import { launchQueuedChatTurn } from '@/routes/agent/session-queue-turn'

import { claimsKey } from './claims'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { TurnRunner } from '@/lib/agent/turn-runner'

const url = process.env.TEST_MONGODB_URI ? process.env.TEST_REDIS_URL : undefined
const redis = url ? new Redis(url) : null
const subscriber = url ? new Redis(url) : null

if (redis)
  useRedis({
    withRedis: ((op: (client: Redis) => Promise<unknown>) => op(redis)) as never,
    getRedis: () => redis,
    getSubscriber: () => subscriber!,
    claimRun: async () => true,
    pingRedis: async () => true,
  })

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
let session = ''
let locked = false

/** What the agent does with each try, in order; it answers once this runs out. */
type Try = {
  fails?: 'busy' | 'error'
  at?: 'before' | 'after'
  moves?: string[]
  /** Its line dropped before the prompt was written, so the same turn starts over. */
  startsOver?: boolean
}
let tries: Try[] = []
/** What the agent was given and answered, and the stream each try ran on. */
let answered: string[] = []
let streams: { name: string; streamId: string }[] = []

const move = async (names: string[]) => {
  const order = names.map((name) => `${name}-${session}`)

  expect(
    await reorderOwnQueued({ userId: OWNER, sessionId: session }, OWNER, order),
  ).toHaveProperty('result')
}

if (redis) {
  useClaudeCodePreviewRuntime({
    resolveConversationChatRuntime: (async () => ({
      runtime: 'claude-code',
      endpoint: { url: 'wss://agent.invalid/acp', authKey: 'k' },
    })) as never,
  })
  useChatPreviewTurn({
    runClaudeCodePreviewChatTurn: async (args) => {
      const step = tries.shift() ?? {}
      const name = args.queued?.renderedText ?? ''
      const state = createPreviewRunState({
        run: args.run,
        userId: args.userId,
        sessionId: args.sessionId,
      })
      const handOff = queuedHandOff(args, state)
      const failure = () =>
        step.fails === 'busy' ? refusal('busy') : new Error('the agent failed')

      streams.push({ name, streamId: args.queued?.chat?.streamId ?? '' })
      try {
        if (step.at === 'before') {
          if (step.moves) await move(step.moves)
          throw failure()
        }
        if (step.startsOver) await handOff.deliver()
        if (!(await handOff.deliver())) {
          state.finish()

          return 'cancelled'
        }
        if (step.moves) await move(step.moves)
        if (step.fails) throw failure()
        await handOff.take()
        await Bun.sleep(30)
        if (state.signal.aborted) {
          state.finish()

          return 'cancelled'
        }
        answered.push(name)
        state.finish()
      } catch (error) {
        const requeued = step.fails === 'busy' && (await handOff.requeue([], [], false, error))

        throw queuedRefusal(error, requeued)
      }
    },
  })
}

const waiting = async () =>
  (await redis!.lrange(pendingKey(OWNER, session), 0, -1)).map(
    (raw) => JSON.parse(raw) as PendingUserMessage,
  )

const running = () => locked

/** The queue runs by itself, retries included, until nothing waits; then nothing else starts. */
async function settled() {
  const until = Date.now() + 30_000

  while (running() || (await waiting()).length > 0) {
    if (Date.now() > until) throw new Error('The queue did not empty')
    await Bun.sleep(50)
  }
  await Bun.sleep(300)
}

const stored = async () =>
  (await agentMessages().find({ sessionId: session, role: 'user' }).toArray())
    .map((message) => (message.parts[0] as { text: string }).text)
    .sort((a, b) => a.localeCompare(b))

describe.skipIf(!redis)('a message moved while its turn starts', () => {
  const enabled = config.redis.enabled

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    config.redis.enabled = true
    await connectDb()
    installQueuedTurnStarter(startQueuedTurn)
    installTurnRunner({
      hasActiveAgentRunForSession: async () => locked,
      claimAgentRunForSession: async (userId, sessionId) => {
        if (locked) return null
        locked = true

        return () => {
          locked = false
          sessionReleased(userId, sessionId)
        }
      },
      launchQueuedChatTurn,
    } as Partial<TurnRunner> as TurnRunner)
  })
  beforeEach(async () => {
    session = `moved-${new ObjectId().toHexString()}`
    ;[locked, tries, answered, streams] = [false, [], [], []]
    await agentConversations().insertOne({
      sessionId: session,
      teamId: TEAM,
      userId: OWNER,
      title: session,
      agentRuntime: 'claude-code',
      firstMessage: 'hi',
      messageCount: 1,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
    // The queue holds still until every message waits.
    locked = true
    for (const [i, name] of ['a', 'b', 'c'].entries()) {
      const id = `${name}-${session}`

      await enqueuePendingUserMessage(OWNER, session, {
        ...buildPendingUserMessage({ renderedText: name, source: 'app', actorUserId: OWNER }),
        id,
        receivedAt: new Date(Date.now() - 1_000 + i).toISOString(),
        chat: {
          streamId: crypto.randomUUID(),
          message: { id, role: 'user', parts: [{ type: 'text', text: name }] },
          locale: 'en',
          localTools: true,
          composer: true,
        },
      })
    }
    locked = false
  })
  afterAll(async () => {
    installQueuedTurnStarter(null)
    resetTurnRunner()
    config.redis.enabled = enabled
    for (const collection of [agentConversations(), agentMessages()])
      await collection.deleteMany({ sessionId: /^moved-/ })
    for (const key of await redis!.keys(`*${OWNER}:moved-*`)) await redis!.del(key)
    for (const member of await redis!.smembers(QUEUED_SESSIONS_KEY))
      if (member.startsWith(`${OWNER}:`)) await redis!.srem(QUEUED_SESSIONS_KEY, member)
    await closeDb()
    redis!.disconnect()
    subscriber!.disconnect()
  })

  /** Every message was answered once, in this order, and nothing of it is left behind. */
  async function allOnce(order: string[]) {
    await settled()
    expect(answered).toEqual(order)
    expect(await stored()).toEqual(['a', 'b', 'c'])
    expect(await redis!.hgetall(claimsKey(OWNER, session))).toEqual({})
  }

  for (const at of ['before', 'after'] as const)
    test(`refused as busy ${at} its delivery, it runs once, by itself, in its new place`, async () => {
      tries = [{ fails: 'busy', at, moves: ['b', 'a', 'c'] }]
      sessionReleased(OWNER, session)
      await allOnce(['b', 'a', 'c'])
      // Its second try has a stream of its own: apps ignore the one that ended.
      const [first, second] = streams.filter(({ name }) => name === 'a')

      expect(second?.streamId).toBeTruthy()
      expect(second?.streamId).not.toBe(first?.streamId)
      expect(streams).toHaveLength(4)
    })

  test('moved to the end and refused again there, it still runs once', async () => {
    tries = [{ fails: 'busy', moves: ['b', 'c', 'a'] }, {}, {}, { fails: 'busy' }]
    sessionReleased(OWNER, session)
    await allOnce(['b', 'c', 'a'])
  })

  test('refused and moved on two tries in a row, each message runs once', async () => {
    tries = [
      { fails: 'busy', moves: ['b', 'a', 'c'] },
      { fails: 'busy', moves: ['c', 'b', 'a'] },
    ]
    sessionReleased(OWNER, session)
    await allOnce(['c', 'b', 'a'])
  })

  test('accepted by its agent, it runs once', async () => {
    tries = [{ moves: ['b', 'c', 'a'] }]
    sessionReleased(OWNER, session)
    await allOnce(['a', 'b', 'c'])
  })

  for (const at of ['before', 'after'] as const)
    test(`failed ${at} its delivery, it does not start again`, async () => {
      tries = [{ fails: 'error', at, moves: ['b', 'a', 'c'] }]
      sessionReleased(OWNER, session)
      await settled()
      expect(answered).toEqual(['b', 'c'])
      expect(streams.map(({ name }) => name)).toEqual(['a', 'b', 'c'])
    })

  test('a turn that starts over before its agent had the message still gives it', async () => {
    tries = [{ startsOver: true }]
    sessionReleased(OWNER, session)
    await allOnce(['a', 'b', 'c'])
  })

  test('refused without being moved, it runs first, as before', async () => {
    tries = [{ fails: 'busy' }]
    sessionReleased(OWNER, session)
    await allOnce(['a', 'b', 'c'])
    expect(await redis!.exists(reorderEpochKey(OWNER, session))).toBe(0)
  })
})
