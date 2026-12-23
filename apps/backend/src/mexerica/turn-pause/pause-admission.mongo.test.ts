// MEP-1574 against a real MongoDB: who a Continue runs as, one effect between Stop and Continue
// with the app's own Stop, and what a pause holds back. Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { systemSender } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { verifyNuphosToken } from '@/lib/identity/token'
import * as runStore from '@/lib/agent/run-store'
import * as runtime from '@/lib/claude-code-preview/session-execution-state'

import type { TriggerRunParams } from '@/lib/agent/turn-runner'

const owner = new ObjectId().toHexString()
const guest = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const bot = `admit-bot-${teamId}`
const T0 = new Date('2026-12-21T12:00:00.000Z')

await import('@/routes/agent')
const { cancelPause, continuePause } = await import('./actions')
const { admitTurnToPause, heldByPause, startedByPerson } = await import('./admission')
const { TURN_PAUSE_SENDER } = await import('./actor')
const store = await import('./store')
const { turnPauseStorage } = await import('./active')
const { runTurn } = await import('@/lib/agent/conversation-turn')
const { stopConversationTurn } = await import('@/routes/agent/run-cancel')
const { admitQueueableChat } = await import('@/routes/agent/session-queue-turn')
const { admitChannelTurn, claimAgentRunForSession } = await import('@/routes/agent/run-registry')
const { listPendingUserMessages } = await import('@/lib/agent/pending-queue')
const { enqueuePendingUserMessage } = await import('@/lib/agent/pending-messages')
const { clearPendingUserMessages, hasPendingUserMessage } =
  await import('@/lib/agent/pending-messages')

const row = {
  sessionId: bot,
  teamId,
  userId: owner,
  title: bot,
  agentRuntime: 'codex',
  generalAccess: 'none',
  participantIds: [guest],
  firstMessage: 'oi',
  messageCount: 0,
  createdAt: T0,
  lastActiveAt: T0,
  claudeCodePreviewContext: { activeTurnKey: bot, activeTurnOrigin: 'user' },
} as never

let seq = 0
const open = async (over: Partial<import('./store').NewTurnPause> = {}) => {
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
    ...over,
  })

  if (!pause) throw new Error('pause not opened')

  return pause
}

const note = (actor: string, sender: string) => ({
  ...buildPendingUserMessage({
    renderedText: 'continue',
    source: 'agent.resource',
    actorUserId: actor,
    metadata: { sender: { ...systemSender(sender, 'Mexerica').sender } } as never,
  }),
  id: `turn-pause-${new ObjectId().toHexString()}-continue`,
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
      await teams().insertOne({
        _id: new ObjectId(teamId),
        name: 'Test',
        avatarUrl: '',
        ownerID: new ObjectId(owner),
        contactEmails: [],
        createdAt: T0,
        updatedAt: T0,
        members: [owner, guest].map((id) => ({
          userId: new ObjectId(id),
          role: 'EDITOR' as const,
          joinedAt: T0,
        })),
      })
    })

    beforeEach(async () => {
      // Each test starts the queue itself, whatever another file left installed.
      installQueuedTurnStarter(null)
      await store.turnPauses().deleteMany({ teamId })
      await clearPendingUserMessages(owner, bot)
      config.mexericaTurnPause.enabled = true
      // Without a Redis of its own the suite queues in memory, which one process keeps.
      turnPauseStorage.durable = () => true
      conv = (await agentConversations().findOne({ sessionId: bot })) as never
    })

    afterEach(() => {
      config.mexericaTurnPause.enabled = false
      resetTurnRunner()
    })

    afterAll(async () => {
      await store.turnPauses().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await teams().deleteOne({ _id: new ObjectId(teamId) })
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

      test('the turn’s own token names who acts and the conversation it runs in', async () => {
        const delivered = capture()

        for (const [actor, sender] of [
          [guest, TURN_PAUSE_SENDER],
          [guest, 'someone-else'],
          [owner, 'someone-else'],
        ] as const)
          await runTurn({ userId: owner, teamId, targetSessionId: bot }, conv, 'agent.resource', [
            note(actor, sender),
          ])
        expect(
          delivered.map(({ nuphosToken }) => verifyNuphosToken(nuphosToken ?? '')),
        ).toMatchObject([
          { sub: guest, sid: bot },
          { sub: guest, sid: bot },
          { sub: owner, sid: bot },
        ])
      })

      test('any other queued message keeps running as the owner', async () => {
        const delivered = capture()

        await runTurn({ userId: owner, teamId, targetSessionId: bot }, conv, 'agent.thread', [
          { ...note(guest, 'someone-else'), source: 'agent.thread' },
        ])
        expect(delivered[0]?.userId).toBe(owner)
        expect(delivered[0]?.conversationOwnerUserId).toBeUndefined()
      })

      test('a teammate’s other notice runs as that teammate, as their Continue does', async () => {
        const delivered = capture()

        await runTurn({ userId: owner, teamId, targetSessionId: bot }, conv, 'agent.resource', [
          note(guest, 'someone-else'),
        ])
        expect(delivered[0]).toMatchObject({ userId: guest, conversationOwnerUserId: owner })
      })

      test('a turn runs as the author of the note it takes, not of the delivery that started it', async () => {
        const delivered = capture()

        await runTurn(
          { userId: owner, actorUserId: guest, teamId, targetSessionId: bot },
          conv,
          'agent.resource',
          [note(owner, 'someone-else')],
        )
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

    describe('the notes a pause hands the Bot, in the real queue', () => {
      const pauseNote = (actor: string, text: string) => ({
        ...note(actor, TURN_PAUSE_SENDER),
        renderedText: text,
      })

      test('each note is its own turn, run as the person who pressed its button', async () => {
        const delivered = capture()
        const { startQueuedTurn } = await import('@/lib/agent/queued-turn')
        const one = pauseNote(guest, 'continue-one')
        const two = pauseNote(owner, 'continue-two')
        const three = pauseNote(guest, 'continue-three')

        for (const item of [one, two, three]) await enqueuePendingUserMessage(owner, bot, item)
        const { queueHead } = await import('@/lib/agent/pending-queue')

        expect(queueHead([one, two, three], owner).map((item) => item.id)).toEqual([one.id])
        expect(queueHead([two, three], owner).map((item) => item.id)).toEqual([two.id])
        for (let i = 0; i < 3; i++) await startQueuedTurn(owner, bot)
        expect(delivered.map((turn) => turn.userId)).toEqual([guest, owner, guest])
        expect(delivered.map((turn) => turn.conversationOwnerUserId)).toEqual([
          owner,
          undefined,
          owner,
        ])
        const ids = ['continue-one', 'continue-two', 'continue-three']

        expect(
          delivered.map((turn) => {
            const text = JSON.stringify(turn.messages.at(-1))

            return ids.filter((id) => text.includes(id))
          }),
        ).toEqual([['continue-one'], ['continue-two'], ['continue-three']])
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
              stopConversationTurn(conv, { yieldToPause: true, actorUserId: owner, human: true }),
            ])
            const after = await store.findTurnPause(pause._id)

            if (continued.kind === 'done') {
              expect(started).toBe(1)
              expect(after?.status).toBe('resumed')
              // Either the Stop yielded and did nothing, or it came after the turn was admitted.
              expect(cancel).toHaveBeenCalledTimes(stopped === 'pause_settled' ? 0 : 1)
              expect(['pause_settled', 'requested']).toContain(stopped)
            } else {
              expect(continued.kind).toBe('conflict')
              expect(stopped).toBe('requested')
              expect(cancel).toHaveBeenCalledTimes(1)
              expect(started).toBe(0)
              expect(after?.status).toBe('cancelled')
              expect(after?.settledBy).toBe(owner)
            }
          }
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })

      test('a Stop while a button’s effect is under way yields to it, however long; once it is done, Stop is Stop', async () => {
        const [, cancel] = quiet()
        const stop = () =>
          stopConversationTurn(conv, { yieldToPause: true, actorUserId: guest, human: true })

        try {
          for (const underway of ['resuming', 'reassigning', 'cancelling'] as const) {
            await store.turnPauses().deleteMany({ teamId })
            cancel!.mockClear()
            const pause = await open()

            const held = await store.settleTurnPause(pause._id, underway, {
              userId: guest,
              via: 'button',
            })

            await store
              .turnPauses()
              .updateOne(
                { _id: pause._id },
                { $set: { settledAt: new Date(Date.now() - 3_600_000) } },
              )
            expect(await stop()).toBe('pause_settled')
            expect(cancel).not.toHaveBeenCalled()
            await store.finishTurnPause(held!)
            expect(await stop()).toBe('requested')
            expect(cancel).toHaveBeenCalledTimes(1)
          }
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })

      test('the Stop that settles a pause records who pressed it, not the conversation’s owner', async () => {
        const [, cancel] = quiet()
        const pause = await open()

        try {
          expect(
            await stopConversationTurn(conv, {
              yieldToPause: true,
              actorUserId: guest,
              human: true,
            }),
          ).toBe('requested')
          expect(await store.findTurnPause(pause._id)).toMatchObject({
            status: 'cancelled',
            via: 'stop',
            settledBy: guest,
          })
          expect(cancel).toHaveBeenCalledTimes(1)
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })

      test('a Stop with an agent’s or a token’s credential stops the runtime and leaves the pause to a person', async () => {
        const [, cancel] = quiet()
        const pause = await open()

        try {
          expect(
            await stopConversationTurn(conv, {
              yieldToPause: true,
              actorUserId: guest,
              human: false,
            }),
          ).toBe('requested')
          expect(cancel).toHaveBeenCalledTimes(1)
          expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })

      test('the Cancel that holds the pause makes its own Stop, and the pause ends cancelled by the person who pressed it', async () => {
        const [, cancel] = quiet()
        const pause = await open()
        const { livePauseActions } = await import('./live')
        const { cancelPause } = await import('./actions')

        try {
          const outcome = await cancelPause(
            conv,
            pause._id,
            guest,
            livePauseActions(stopConversationTurn),
          )

          expect(outcome.kind).toBe('done')
          expect(cancel).toHaveBeenCalledTimes(1)
          expect(await store.findTurnPause(pause._id)).toMatchObject({
            status: 'cancelled',
            via: 'button',
            settledBy: guest,
          })
        } finally {
          for (const spy of quiet()) spy.mockRestore()
        }
      })

      test('a Stop during a Reassign that is still starting its turn yields to it and has no effect', async () => {
        const [, cancel] = quiet()
        const pause = await open({ channelId: `chat-${teamId}` })
        const { reassignPause } = await import('./actions')
        const targetId = `${bot}-target`
        const gate = Promise.withResolvers<void>()
        const began = Promise.withResolvers<void>()
        const reassign = reassignPause(conv, pause._id, targetId, guest, {
          now: () => new Date(),
          stop: async () => {},
          startTurn: async () => {
            began.resolve()
            await gate.promise
          },
          released: () => {},
          readTarget: async () => ({ ...(conv as object), sessionId: targetId }) as never,
          candidates: async () => [{ sessionId: targetId, title: 'target' }],
        })

        try {
          await began.promise
          expect(
            await stopConversationTurn(conv, {
              yieldToPause: true,
              actorUserId: owner,
              human: true,
            }),
          ).toBe('pause_settled')
          expect(cancel).not.toHaveBeenCalled()
          gate.resolve()
          expect((await reassign).kind).toBe('done')
          expect(await store.findTurnPause(pause._id)).toMatchObject({
            status: 'reassigned',
            settledBy: guest,
          })
        } finally {
          gate.resolve()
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

        expect(await heldByPause(bot, { id: 'm', source: 'app' })).toBe(true)
        config.mexericaTurnPause.enabled = false
        expect(await heldByPause(bot, { id: 'm', source: 'app' })).toBe(false)
        config.mexericaTurnPause.enabled = true
        await store.settleOpenPauses(bot, 'cancelled', { via: 'stop' })
        expect((await store.findTurnPause(pause._id))?.status).toBe('cancelled')
        expect(await heldByPause(bot, { id: 'm', source: 'app' })).toBe(false)
      })

      test('a turn nobody typed is refused while the pause lasts, and the pause stays', async () => {
        const pause = await open()

        await expect(
          admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: false }),
        ).rejects.toMatchObject({ status: 409, code: 'runtime_not_accepting_message' })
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

      describe('a send from the app, through the real admission', () => {
        const send = (id: string, context: { signedIn?: true } = {}) =>
          admitQueueableChat({
            body: { id: bot } as never,
            conversation: conv,
            runOwnerUserId: owner,
            userId: guest,
            streamId: `stream-${id}`,
            readOnlyResume: false,
            clientView: [{ id, role: 'user', parts: [{ type: 'text', text: 'hello' }] }],
            snapshot: undefined,
            context: { locale: 'en', localTools: false, ...context } as never,
            credentialAccess: undefined,
          })

        test('what a token or an agent sends waits in the queue and does not end the pause', async () => {
          const pause = await open()
          const result = await send('token-send')

          expect(result).toEqual({ mode: 'queued' })
          expect(await hasPendingUserMessage(owner, bot, 'token-send')).toBe(true)
          expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
        })

        test('what a person sends from the signed-in app is admitted, and its turn then ends the pause', async () => {
          const pause = await open()
          const result = await send('app-send', { signedIn: true })

          expect(result).toMatchObject({ mode: 'run' })
          if (result?.mode === 'run') result.release()
          expect(await hasPendingUserMessage(owner, bot, 'app-send')).toBe(false)
          expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
          await admitTurnToPause({ sessionId: bot, actorUserId: guest, byPerson: true })
          expect((await store.findTurnPause(pause._id))?.status).toBe('resumed')
        })

        test('with no pause open a send of any credential runs at once', async () => {
          const result = await send('plain-send')

          expect(result).toMatchObject({ mode: 'run' })
          if (result?.mode === 'run') result.release()
        })
      })

      test('only a message typed in the signed-in app is a person’s own start', () => {
        expect(startedByPerson({ humanTurn: true, signedIn: true })).toBe(true)
        expect(startedByPerson({ humanTurn: true })).toBe(false)
        expect(startedByPerson({ signedIn: true })).toBe(false)
        expect(startedByPerson({})).toBe(false)
      })

      test('with the flag off every start is admitted and nothing is read', async () => {
        const pause = await open()

        config.mexericaTurnPause.enabled = false
        await admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: false })
        await admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: true })
        expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
      })

      describe('the chat channels stay outside the pause', () => {
        const channels = ['slack', 'lark', 'discord', 'whatsapp']
        const timing = { pollMs: 5, timeoutMs: 80 }
        const post = (source: string) =>
          buildPendingUserMessage({ renderedText: `a ${source} post`, source, actorUserId: owner })

        /** What a post does on an idle session and behind a busy one, with the pause on or off. */
        async function observe(source: string, pause: boolean) {
          config.mexericaTurnPause.enabled = pause
          if (pause) await open()
          else await store.turnPauses().deleteMany({ teamId })
          await clearPendingUserMessages(owner, bot)
          let idleNotices = 0
          const idle = await admitChannelTurn(
            {
              userId: owner,
              sessionId: bot,
              message: post(source),
              actorUserId: owner,
              onQueued: async () => {
                idleNotices++
              },
            },
            timing,
          )

          if (idle.mode === 'run') idle.release()
          const busy = await claimAgentRunForSession(owner, bot)
          let notices = 0
          const started = Date.now()
          const expired = await admitChannelTurn(
            {
              userId: owner,
              sessionId: bot,
              message: post(source),
              actorUserId: owner,
              onQueued: async () => {
                notices++
              },
            },
            timing,
          )
          const waited = Date.now() - started
          const lateMessage = post(source)
          const late = admitChannelTurn(
            { userId: owner, sessionId: bot, message: lateMessage, actorUserId: owner },
            { pollMs: 5, timeoutMs: 2_000 },
          )

          await new Promise((resolve) => setTimeout(resolve, 40))
          busy?.()
          const later = await late

          if (later.mode === 'run') later.release()

          return {
            idleNotices,
            idle: idle.mode === 'run' ? { mode: idle.mode, carried: idle.carried } : idle,
            expired: expired.mode,
            notices,
            promptly: waited < 1_000,
            later:
              later.mode === 'run' ? { mode: later.mode, carried: later.carried.length } : later,
            left: (await listPendingUserMessages(owner, bot)).length,
          }
        }

        for (const source of channels) {
          test(`a ${source} post goes the way it went before the pause: same result with the flag off and with it on and a pause open`, async () => {
            const off = await observe(source, false)
            const on = await observe(source, true)

            expect(on).toEqual(off)
            expect(off.idle).toEqual({ mode: 'run', carried: [] })
            expect(off.idleNotices).toBe(0)
            expect(off.expired).toBe('expired')
            expect(off.promptly).toBe(true)
            expect(off.later).toEqual({ mode: 'run', carried: 0 })
            expect(off.left).toBe(0)
          })
        }

        test('a channel’s post neither waits for the pause nor decides it, and its turn is admitted', async () => {
          const pause = await open()
          const result = await admitChannelTurn(
            { userId: owner, sessionId: bot, message: post('slack'), actorUserId: owner },
            timing,
          )

          expect(result.mode).toBe('run')
          if (result.mode === 'run') result.release()
          for (const source of ['slack.agent', 'lark.agent', 'discord.agent', 'whatsapp.agent']) {
            await admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: false, source })
          }
          expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
          expect(await heldByPause(bot, { id: 'm', source: 'slack' })).toBe(false)
        })

        test('every other source stays held or refused while the pause lasts', async () => {
          await open()
          for (const source of [
            'app',
            'agent.thread',
            'agent.resource',
            'mcp',
            'app.computer_wait',
          ]) {
            expect(await heldByPause(bot, { id: 'm', source: source })).toBe(true)
            await expect(
              admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: false, source }),
            ).rejects.toMatchObject({ status: 409, code: 'runtime_not_accepting_message' })
          }
        })
      })

      test('what waits in the durable queue for the pause is found and run after a restart, with no waiter in memory', async () => {
        const delivered = capture()
        const { startQueuedTurn } = await import('@/lib/agent/queued-turn')
        const { scanQueuedSessions } = await import('@/lib/agent/pending-queue')
        const pause = await open()
        const waiting = {
          ...buildPendingUserMessage({
            renderedText: 'queued during the pause',
            source: 'agent.resource',
            actorUserId: owner,
            metadata: { sender: { ...systemSender('someone', 'Someone').sender } } as never,
          }),
        }

        await enqueuePendingUserMessage(owner, bot, waiting)
        // The sweep that restarts queues after a restart finds the session; the pause holds it.
        const found = await scanQueuedSessions('0')

        expect(found.sessions).toContainEqual({ userId: owner, sessionId: bot })
        await startQueuedTurn(owner, bot)
        expect(delivered).toHaveLength(0)
        expect(await hasPendingUserMessage(owner, bot, waiting.id)).toBe(true)
        await store.settleOpenPauses(bot, 'resumed', { userId: owner, via: 'button' })
        expect((await store.findTurnPause(pause._id))?.status).toBe('resumed')
        await startQueuedTurn(owner, bot)
        expect(delivered).toHaveLength(1)
        expect(await hasPendingUserMessage(owner, bot, waiting.id)).toBe(false)
      })
    })
  },
)
