// A queued message leaves the queue once its agent has it: a server that stops midway, a turn that
// loses its session and an older server on the same queue. Against a real Redis and a real MongoDB,
// so it runs when TEST_REDIS_URL and TEST_MONGODB_URI are set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { removeTestTeam, seedActiveTeam } from '@/lib/test/team-membership-fixture'
import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import {
  buildPendingUserMessage,
  enqueuePendingUserMessage,
  hasPendingUserMessage,
  pendingKey,
  QUEUED_SESSIONS_KEY,
} from '@/lib/agent/pending-messages'
import { takePendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { requeueTurnQueue } from '@/lib/agent/session-released'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { releaseClaim, sweepStaleClaims } from '@/mexerica/steer-claim-store'

import { CLAIMED_SESSIONS_KEY, claimsKey, HOLD_MS } from './claims'
import { deliverHeld, reserveDirect } from './deliver'
import { flakyRedis } from './flaky-redis.fixture'
import { forgetHeld, heldOver, letGoHeld } from './holds'
import { deliveryOf, recordDelivered, recordReturned, recordStarting } from './record'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { TriggerRunParams } from '@/lib/agent/turn-runner'

const url = process.env.TEST_MONGODB_URI ? process.env.TEST_REDIS_URL : undefined
const redis = url ? await flakyRedis(url) : null

useRedis({ withRedis: ((op: never) => redis!.withRedis(op)) as never })

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const SESSION = `delivery-${TEAM}`
const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 12, 0, second)).toISOString()
const agent = (text: string, second: number, actorUserId = OWNER): PendingUserMessage => ({
  ...buildPendingUserMessage({ renderedText: text, source: 'agent.thread', actorUserId }),
  receivedAt: at(second),
})
const waiting = async () =>
  (await redis!.direct.lrange(pendingKey(OWNER, SESSION), 0, -1)).map(
    (raw) => JSON.parse(raw) as PendingUserMessage,
  )
const texts = async () => (await waiting()).map((message) => message.renderedText)
const reserved = () => redis!.direct.hgetall(claimsKey(OWNER, SESSION))

async function eventually(check: () => Promise<void> | void) {
  for (let i = 0; ; i++)
    try {
      return await check()
    } catch (error) {
      if (i > 60) throw error
      await Bun.sleep(100)
    }
}

/** What each turn gave its agent. */
const given: string[][] = []
let locked = false

type Step = 'none' | 'stops-before' | 'fails-before'
let step: Step = 'none'

/** Where the server stopped: the turn neither ends nor lets its session go. */
let stopped = Promise.withResolvers<void>()

async function run(params: TriggerRunParams) {
  const inputs = params.messages.filter((message) => message.role === 'user')

  await agentMessages()
    .insertMany(
      inputs.map((message, index) => ({
        sessionId: SESSION,
        userId: OWNER,
        messageId: message.id,
        role: 'user',
        parts: message.parts,
        index,
        createdAt: new Date(),
      })) as never,
      { ordered: false },
    )
    .catch(() => {})
  if (step === 'stops-before') {
    stopped.resolve()
    await new Promise(() => {})
  }
  if (step === 'fails-before') {
    heldOver(OWNER, SESSION, params.messages)
    throw new Error('the runtime is gone')
  }
  if (!(await deliverHeld({ userId: OWNER, sessionId: SESSION, inputs: inputs.map((m) => m.id) })))
    return { status: 'completed' as const, finishReason: 'cancelled' }
  given.push(inputs.map((m) => (m.parts[0] as { text: string }).text))

  return { status: 'completed' as const, finishReason: 'stop' }
}

/** This server is gone, with what it knew; its session lock lapsed. */
function restart() {
  forgetHeld()
  locked = false
  step = 'none'
}

async function startAndStop() {
  step = 'stops-before'
  stopped = Promise.withResolvers()
  void startQueuedTurn(OWNER, SESSION).catch(() => {})
  await stopped.promise
}

describe.skipIf(!redis)('a queued message and its agent', () => {
  const enabled = config.redis.enabled

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    config.redis.enabled = true
    await connectDb()
    await seedActiveTeam(TEAM, OWNER)
  })
  beforeEach(async () => {
    restart()
    given.length = 0
    redis!.recover()
    await redis!.withRedis((c) => c.ping())
    await redis!.direct.del(pendingKey(OWNER, SESSION), claimsKey(OWNER, SESSION))
    await redis!.direct.srem(QUEUED_SESSIONS_KEY, `${OWNER}:${SESSION}`)
    await redis!.direct.srem(CLAIMED_SESSIONS_KEY, `${OWNER}:${SESSION}`)
    await agentConversations().deleteMany({ sessionId: SESSION })
    await agentMessages().deleteMany({ sessionId: SESSION })
    await agentConversations().insertOne({
      sessionId: SESSION,
      teamId: TEAM,
      userId: OWNER,
      title: SESSION,
      agentRuntime: 'codex',
      firstMessage: 'hi',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
    installTurnRunner({
      hasActiveAgentRunForSession: async () => locked,
      claimAgentRunForSession: async () => {
        if (locked) return null
        locked = true

        return () => {
          void (letGoHeld(OWNER, SESSION) ?? Promise.resolve()).then(() => {
            locked = false
          })
        }
      },
      runAgentForTrigger: run as never,
    } as never)
  })
  afterAll(async () => {
    restart()
    resetTurnRunner()
    config.redis.enabled = enabled
    await agentConversations().deleteMany({ sessionId: SESSION })
    await agentMessages().deleteMany({ sessionId: SESSION })
    await removeTestTeam(TEAM)
    await closeDb()
    redis!.close()
  })

  test('it leaves the queue for good once its agent has it', async () => {
    await enqueuePendingUserMessage(OWNER, SESSION, agent('once', 1))
    await startQueuedTurn(OWNER, SESSION)
    expect(given).toEqual([['once']])
    await eventually(async () => {
      expect([await texts(), await reserved()]).toEqual([[], {}])
    })
  })

  test('a server that stops before that leaves it to the next one, in its order and as it was', async () => {
    const first = agent('first', 1)

    await enqueuePendingUserMessage(OWNER, SESSION, first)
    await startAndStop()
    // Taken, yet still known as waiting: a second delivery of it is not accepted twice.
    expect(await texts()).toEqual([])
    expect(await hasPendingUserMessage(OWNER, SESSION, first.id)).toBe(true)
    await enqueuePendingUserMessage(OWNER, SESSION, agent('second', 2))
    restart()
    // The stopped turn had stored it in the conversation, which is not a sign that it ran.
    expect(await agentMessages().countDocuments({ sessionId: SESSION })).toBe(1)
    await startQueuedTurn(OWNER, SESSION)
    expect(given).toEqual([['first', 'second']])
    await eventually(async () => {
      expect([await texts(), await reserved()]).toEqual([[], {}])
    })
  })

  test('a server that stops right after that does not make it run again', async () => {
    const message = agent('ran', 1)

    await enqueuePendingUserMessage(OWNER, SESSION, message)
    await takePendingUserMessages(OWNER, SESSION, [message], 'forTurn')
    expect(await recordDelivered(SESSION, [message])).toBe(true)
    restart()
    await enqueuePendingUserMessage(OWNER, SESSION, agent('next', 2))
    await startQueuedTurn(OWNER, SESSION)
    expect(given).toEqual([['next']])
    await eventually(async () => {
      expect(await reserved()).toEqual({})
    })
  })

  test('a send that runs at once goes to the queue if its server dies before its agent has it', async () => {
    const message = agent('direct', 1)

    await reserveDirect(OWNER, SESSION, message)
    expect(await texts()).toEqual([])
    restart()
    await sweepStaleClaims(Date.now() + HOLD_MS + 1)
    expect(await waiting()).toEqual([{ ...message, attempts: 1 }])
    await startQueuedTurn(OWNER, SESSION)
    expect(given).toEqual([['direct']])
  })

  test('a send that runs at once never runs again once its agent has it or its turn is over', async () => {
    await reserveDirect(OWNER, SESSION, agent('delivered', 1))
    expect(await deliverHeld({ userId: OWNER, sessionId: SESSION, inputs: [] })).toBe(true)
    await reserveDirect(OWNER, SESSION, agent('refused', 2))
    await letGoHeld(OWNER, SESSION)
    await eventually(async () => {
      expect([await texts(), await reserved()]).toEqual([[], {}])
    })

    const kept = agent('died right after', 3)

    await reserveDirect(OWNER, SESSION, kept)
    expect(await recordDelivered(SESSION, [kept])).toBe(true)
    restart()
    await sweepStaleClaims(Date.now() + HOLD_MS + 1)
    expect([await texts(), await reserved()]).toEqual([[], {}])
  })

  test('with nothing else waiting, the sweep puts it back between its neighbours', async () => {
    const [before, mine, after] = [agent('a', 1), agent('b', 2, 'teammate'), agent('c', 3)]

    for (const message of [before, mine, after])
      await enqueuePendingUserMessage(OWNER, SESSION, message)
    await takePendingUserMessages(OWNER, SESSION, [mine], 'forTurn')
    restart()
    await sweepStaleClaims(Date.now())
    expect(await texts()).toEqual(['a', 'c'])
    await sweepStaleClaims(Date.now() + HOLD_MS + 1)
    expect(await texts()).toEqual(['a', 'b', 'c'])
    // Who sent it, and everything else about it, is what it was.
    expect((await waiting())[1]).toEqual({ ...mine, attempts: 1 })
  })

  test('of a turn that lost its session and the one that replaced it, one delivers', async () => {
    const message = agent('contested', 1)
    const next = await recordReturned(SESSION, message)

    expect(next).toEqual({ ...message, attempts: 1 })
    expect(await recordDelivered(SESSION, [message])).toBe(false)
    expect(await recordDelivered(SESSION, [next!])).toBe(true)
    // Recovering it once more finds it delivered.
    expect(await recordReturned(SESSION, next!)).toBeNull()
    expect(
      await Promise.all([1, 2, 3].map(() => recordDelivered(SESSION, [agent('x', 2), next!]))),
    ).toEqual([false, false, false])
  })

  test('a send that was starting is told from one that ran', async () => {
    const message = agent('send', 1)

    expect(await deliveryOf(SESSION, message)).toBeUndefined()
    await recordStarting(SESSION, message)
    expect(await deliveryOf(SESSION, message)).toBe('starting')
    await recordDelivered(SESSION, [message])
    expect(await deliveryOf(SESSION, message)).toBe('delivered')
    expect(await deliveryOf(SESSION, { ...message, attempts: 1 })).toBeUndefined()
  })

  test('a try lost as its connection closed is told from the next, however many there were', async () => {
    const offlineSince = new Date().toISOString()

    await enqueuePendingUserMessage(OWNER, SESSION, agent('redial', 1))
    for (const attempts of [1, 2, 3]) {
      const [message] = await waiting()

      // Marked as its agent's just before the prompt, which then never left.
      expect(await recordDelivered(SESSION, [message!])).toBe(true)
      await requeueTurnQueue(OWNER, SESSION, [], message, { waiting: true, offlineSince })
      const [next] = await waiting()

      expect(next).toMatchObject({ id: message!.id, attempts, offlineSince })
      expect(next!.retryAfter).toBeUndefined()
      expect(await deliveryOf(SESSION, next!)).toBeUndefined()
    }
  })

  test('an older server puts it back with its own sweep, and it runs once', async () => {
    const message = agent('rollout', 1)

    await enqueuePendingUserMessage(OWNER, SESSION, message)
    await takePendingUserMessages(OWNER, SESSION, [message], 'forTurn')
    restart()
    // As that sweep settles any reservation: by its field and owner.
    const [field] = Object.keys(await reserved())

    expect(await releaseClaim(OWNER, SESSION, field!, field!.split(':')[0]!)).toBe(true)
    expect(await waiting()).toEqual([message])
    await startQueuedTurn(OWNER, SESSION)
    await startQueuedTurn(OWNER, SESSION)
    expect(given).toEqual([['rollout']])
  })

  test('a turn that failed and told its sender does not put it back', async () => {
    await enqueuePendingUserMessage(OWNER, SESSION, agent('failed', 1))
    step = 'fails-before'
    await startQueuedTurn(OWNER, SESSION).catch(() => {})
    await eventually(async () => {
      expect([await texts(), await reserved()]).toEqual([[], {}])
    })
  })

  test('a refused turn whose Redis is away puts it back once Redis answers, once', async () => {
    const message = agent('refused', 1)

    await enqueuePendingUserMessage(OWNER, SESSION, message)
    await takePendingUserMessages(OWNER, SESSION, [message], 'forTurn')
    redis!.fail('slow', message.id, 60_000)
    await requeueTurnQueue(OWNER, SESSION, [], message)
    redis!.recover()
    await eventually(async () => {
      expect([await texts(), await reserved()]).toEqual([['refused'], {}])
    })
  })
})
