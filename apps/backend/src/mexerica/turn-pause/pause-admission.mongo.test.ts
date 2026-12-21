// MEP-1574 against a real MongoDB: who a Continue runs as, one effect between Stop and Continue
// with the app's own Stop, and what a pause holds back. Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { systemSender } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import * as runStore from '@/lib/agent/run-store'
import * as runtime from '@/lib/claude-code-preview/session-execution-state'

import type { TriggerRunParams } from '@/lib/agent/turn-runner'

const owner = new ObjectId().toHexString()
const guest = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const bot = `admit-bot-${teamId}`
const T0 = new Date('2026-12-21T12:00:00.000Z')

await import('@/routes/agent')
const { continuePause } = await import('./actions')
const { admitTurnToPause, queueHeldByPause } = await import('./admission')
const { TURN_PAUSE_SENDER } = await import('./actor')
const store = await import('./store')
const { runTurn } = await import('@/lib/agent/conversation-turn')
const { stopConversationTurn } = await import('@/routes/agent/run-cancel')
const { awaitQueuedTurn } = await import('@/routes/agent/run-registry')
const { enqueuePendingUserMessage } = await import('@/lib/agent/pending-messages')
const { clearPendingUserMessages } = await import('@/lib/agent/pending-messages')

const row = {
  sessionId: bot,
  teamId,
  userId: owner,
  title: bot,
  agentRuntime: 'codex',
  generalAccess: 'none',
  firstMessage: 'oi',
  messageCount: 0,
  createdAt: T0,
  lastActiveAt: T0,
  claudeCodePreviewContext: { activeTurnKey: bot, activeTurnOrigin: 'user' },
} as never

let seq = 0
const open = async () => {
  const pause = await store.openTurnPause({
    teamId,
    sessionId: bot,
    ownerUserId: owner,
    turnKey: `turn-${++seq}`,
    streamId: 'stream-1',
    code: 'repeat',
    count: 12,
    tool: 'Read',
    summary: { steps: 12, failed: 0, tools: [{ name: 'Read', count: 12 }] },
    pausedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  })

  if (!pause) throw new Error('pause not opened')

  return pause
}

const note = (actor: string, sender: string) =>
  buildPendingUserMessage({
    renderedText: 'continue',
    source: 'agent.resource',
    actorUserId: actor,
    metadata: { sender: { ...systemSender(sender, 'Mexerica').sender } } as never,
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'a paused turn: who acts and what it holds back',
  () => {
    let conv: never

    beforeAll(async () => {
      if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
        throw new Error('Use an isolated Mongo test database')
      await connectDb()
      await store.setupTurnPauseIndexes()
      await agentConversations().insertOne(row)
    })

    beforeEach(async () => {
      await store.turnPauses().deleteMany({ teamId })
      await clearPendingUserMessages(owner, bot)
      config.mexericaTurnPause.enabled = true
      conv = (await agentConversations().findOne({ sessionId: bot })) as never
    })

    afterEach(() => {
      config.mexericaTurnPause.enabled = false
      resetTurnRunner()
    })

    afterAll(async () => {
      await store.turnPauses().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await closeDb()
    })

    const capture = () => {
      const delivered: TriggerRunParams[] = []

      installTurnRunner({
        runAgentForTrigger: (params) => {
          delivered.push(params)

          return Promise.resolve({ status: 'paused' })
        },
      })

      return delivered
    }

    describe('who a Continue runs as', () => {
      test('the person who pressed it, on the owner’s conversation', async () => {
        const delivered = capture()
        const message = note(guest, TURN_PAUSE_SENDER)

        await runTurn(
          { userId: owner, actorUserId: guest, teamId, targetSessionId: bot },
          conv,
          'agent.resource',
          [message],
        )
        expect(delivered).toHaveLength(1)
        expect(delivered[0]).toMatchObject({
          userId: guest,
          conversationOwnerUserId: owner,
          sessionId: bot,
        })
      })

      test('the owner pressing it runs as the owner, with no second identity', async () => {
        const delivered = capture()

        await runTurn(
          { userId: owner, actorUserId: owner, teamId, targetSessionId: bot },
          conv,
          'agent.resource',
          [note(owner, TURN_PAUSE_SENDER)],
        )
        expect(delivered[0]?.userId).toBe(owner)
        expect(delivered[0]?.conversationOwnerUserId).toBeUndefined()
      })

      test('a note that waited in the queue still runs as the person who pressed the button', async () => {
        const delivered = capture()

        await runTurn({ userId: owner, teamId, targetSessionId: bot }, conv, 'agent.resource', [
          note(guest, TURN_PAUSE_SENDER),
        ])
        expect(delivered[0]).toMatchObject({ userId: guest, conversationOwnerUserId: owner })
      })

      test('any other queued message keeps running as the owner', async () => {
        const delivered = capture()

        await runTurn({ userId: owner, teamId, targetSessionId: bot }, conv, 'agent.resource', [
          note(guest, 'someone-else'),
        ])
        expect(delivered[0]?.userId).toBe(owner)
        expect(delivered[0]?.conversationOwnerUserId).toBeUndefined()
      })

      test('Continue hands the actor to the turn it starts', async () => {
        const pause = await open()
        const started: Record<string, unknown>[] = []

        await continuePause(conv, pause._id, guest, {
          now: () => new Date(),
          stop: async () => {},
          startTurn: async (data) => {
            started.push({ ...data })
          },
          released: () => {},
          readTarget: async () => null,
          candidates: async () => [],
        })
        expect(started[0]).toMatchObject({ userId: owner, actorUserId: guest })
      })
    })

    describe('Stop against Continue, with the app’s own Stop', () => {
      const quiet = () => [
        spyOn(runStore, 'getActiveAgentRunForSession').mockResolvedValue(null as never),
        spyOn(runtime, 'cancelConversationRuntime').mockResolvedValue(undefined as never),
      ]

      test('exactly one of them has its effect', async () => {
        const [, cancel] = quiet()

        try {
          for (let i = 0; i < 25; i++) {
            await store.turnPauses().deleteMany({ teamId })
            cancel!.mockClear()
            const pause = await open()
            let started = 0
            const [continued, stopped] = await Promise.all([
              continuePause(conv, pause._id, guest, {
                now: () => new Date(),
                stop: async () => {},
                startTurn: async () => {
                  started++
                },
                released: () => {},
                readTarget: async () => null,
                candidates: async () => [],
              }),
              stopConversationTurn(conv, { yieldToPause: true }),
            ])
            const after = await store.findTurnPause(pause._id)

            if (continued.kind === 'done') {
              expect(started).toBe(1)
              expect(after?.status).toBe('resumed')
              expect(after?.startedAt).toBeDefined()
              // Either the Stop yielded and did nothing, or it came after the turn was admitted.
              expect(cancel).toHaveBeenCalledTimes(stopped === 'pause_settled' ? 0 : 1)
              expect(['pause_settled', 'requested']).toContain(stopped)
            } else {
              expect(continued.kind).toBe('conflict')
              expect(stopped).toBe('requested')
              expect(cancel).toHaveBeenCalledTimes(1)
              expect(started).toBe(0)
              expect(after?.status).toBe('cancelled')
            }
          }
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })

      test('a Stop right after a Continue whose turn is not admitted yet yields to it; once it runs, Stop is Stop', async () => {
        const [, cancel] = quiet()
        const pause = await open()

        try {
          await store.settleTurnPause(pause._id, 'resumed', { userId: guest, via: 'button' })
          expect(await stopConversationTurn(conv, { yieldToPause: true })).toBe('pause_settled')
          expect(cancel).not.toHaveBeenCalled()
          await store.markPauseTurnStarted(pause._id)
          expect(await stopConversationTurn(conv, { yieldToPause: true })).toBe('requested')
          expect(cancel).toHaveBeenCalledTimes(1)
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })

      test('a Stop that finds no pause is the plain Stop', async () => {
        const [, cancel] = quiet()

        try {
          expect(await stopConversationTurn(conv, { yieldToPause: true })).toBe('requested')
          expect(cancel).toHaveBeenCalledTimes(1)
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })

      test('with the flag off the Stop does not read the pauses', async () => {
        const [, cancel] = quiet()
        const pause = await open()

        config.mexericaTurnPause.enabled = false
        try {
          expect(await stopConversationTurn(conv, { yieldToPause: true })).toBe('requested')
          expect(cancel).toHaveBeenCalledTimes(1)
          expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })
    })

    describe('what a pause holds back', () => {
      test('the queue of the session, only while the flag is on and the pause is open', async () => {
        const pause = await open()

        expect(await queueHeldByPause(bot)).toBe(true)
        config.mexericaTurnPause.enabled = false
        expect(await queueHeldByPause(bot)).toBe(false)
        config.mexericaTurnPause.enabled = true
        await store.settleOpenPauses(bot, 'cancelled', { via: 'stop' })
        expect((await store.findTurnPause(pause._id))?.status).toBe('cancelled')
        expect(await queueHeldByPause(bot)).toBe(false)
      })

      test('a turn nobody typed is refused while the pause lasts, and the pause stays', async () => {
        const pause = await open()

        await expect(
          admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: false }),
        ).rejects.toMatchObject({ status: 409, code: 'turn_paused' })
        expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
      })

      test('a message a person types ends the pause and goes on', async () => {
        const pause = await open()

        await admitTurnToPause({ sessionId: bot, actorUserId: guest, byPerson: true })
        expect(await store.findTurnPause(pause._id)).toMatchObject({
          status: 'resumed',
          via: 'message',
          settledBy: guest,
        })
        await admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: false })
      })

      test('with the flag off every start is admitted and nothing is read', async () => {
        const pause = await open()

        config.mexericaTurnPause.enabled = false
        await admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: false })
        await admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: true })
        expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
      })

      test('a post already waiting in the queue is not taken while the pause lasts', async () => {
        const waiting = buildPendingUserMessage({
          renderedText: 'queued before the pause',
          source: 'slack',
          actorUserId: owner,
        })

        await enqueuePendingUserMessage(owner, bot, waiting)
        const pause = await open()
        const timing = { pollMs: 5, timeoutMs: 80 }
        const held = await awaitQueuedTurn(
          { userId: owner, sessionId: bot, messageId: waiting.id },
          timing,
        )

        expect(held.mode).toBe('expired')
        await clearPendingUserMessages(owner, bot)
        await enqueuePendingUserMessage(owner, bot, waiting)
        await store.settleOpenPauses(bot, 'resumed', { userId: owner, via: 'button' })
        expect((await store.findTurnPause(pause._id))?.status).toBe('resumed')
        const freed = await awaitQueuedTurn(
          { userId: owner, sessionId: bot, messageId: waiting.id },
          timing,
        )

        expect(freed.mode).toBe('run')
        if (freed.mode === 'run') freed.release()
      })
    })
  },
)
