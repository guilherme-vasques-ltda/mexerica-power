// MEP-1574 against a real MongoDB: what a paused turn's queue keeps, who may still move it on when
// its note runs, and what becomes of a decision whose process went away. Runs when
// TEST_MONGODB_URI is set; with a Redis configured too, the queue is the real one.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { channelNoticeSender } from '@/lib/agent/channel-wake'
import { channelNotice } from '@/lib/agent/db/channel-notes'
import { agentConversations } from '@/lib/agent/db/shared'
import * as runAdmission from '@/lib/agent/run-admission'
import * as runStore from '@/lib/agent/run-store'
import { systemSender } from '@/lib/agent/message-metadata'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
  hasPendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import * as runtime from '@/lib/claude-code-preview/session-execution-state'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { TURN_PAUSE_SENDER, pauseNoteId } from './actor'

import type { PauseActionDeps } from './actions'
import type { TurnPause, TurnPauseUnderway } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { TriggerRunParams } from '@/lib/agent/turn-runner'

await import('@/routes/agent')
const { cancelPause, continuePause } = await import('./actions')
const { turnPauseActive, turnPauseStorage } = await import('./active')
const { admitTurnToPause, heldByPause, pauseGate } = await import('./admission')
const { livePauseActions } = await import('./live')
const { createTurnPauseRoutes, turnPauseCapabilities } = await import('./routes')
const store = await import('./store')
const { turnPausing } = await import('./turn-wiring')
const { deliverHeld } = await import('@/mexerica/queue-delivery/deliver')
const { startConversationTurn } = await import('@/lib/agent/conversation-turn')
const { startQueuedTurn } = await import('@/lib/agent/queued-turn')
const { turnQueue } = await import('@/mexerica/owner-typed')
const { stopConversationTurn } = await import('@/routes/agent/run-cancel')
const { admitChannelTurn, claimAgentRunForSession } = await import('@/routes/agent/run-registry')
const { claimAgentRunOrEnqueue } = await import('@/routes/agent/claim-or-enqueue')
const { admitQueueableChat } = await import('@/routes/agent/session-queue-turn')

const owner = new ObjectId().toHexString()
const guest = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const bot = `effect-bot-${teamId}`
const other = `effect-other-${teamId}`
const group = `effect-group-${teamId}`
const T0 = new Date('2026-12-21T12:00:00.000Z')
const CHANNELS = ['slack', 'lark', 'discord', 'whatsapp']

const conversation = (sessionId: string, extra: Record<string, unknown> = {}) =>
  ({
    sessionId,
    teamId,
    userId: owner,
    title: sessionId,
    agentRuntime: 'codex',
    generalAccess: 'none',
    participantIds: [guest],
    firstMessage: 'oi',
    messageCount: 0,
    createdAt: T0,
    lastActiveAt: T0,
    ...extra,
  }) as never

let seq = 0
const open = async (over: Partial<import('./store').NewTurnPause> = {}) => {
  const pause = await store.openTurnPause({
    teamId,
    sessionId: bot,
    ownerUserId: owner,
    turnKey: `turn-${++seq}`,
    streamId: 'paused-stream',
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

const queued = (source: string, text: string, actorUserId = owner): PendingUserMessage =>
  buildPendingUserMessage({
    renderedText: text,
    source,
    actorUserId,
    metadata: systemSender('someone', 'Someone'),
  })
const fromApp = (text: string): PendingUserMessage => {
  const message = queued('app', text)

  return {
    ...message,
    chat: {
      locale: 'en',
      localTools: false,
      streamId: `stream-${message.id}`,
      message: { id: message.id, role: 'user', parts: [{ type: 'text', text }] },
    } as never,
  }
}
const note = (pause: TurnPause, kind: 'continue' | 'reassign', actor = guest) => ({
  ...buildPendingUserMessage({
    renderedText: `note ${kind}`,
    source: 'agent.resource',
    actorUserId: actor,
    metadata: systemSender(TURN_PAUSE_SENDER, 'Mexerica'),
  }),
  id: pauseNoteId(pause._id, kind),
})

const waitingTexts = async (sessionId = bot) =>
  (await listPendingUserMessages(owner, sessionId)).map((message) => message.renderedText)
const statusOf = async (pause: TurnPause) => (await store.findTurnPause(pause._id))?.status
/** The session's next claim: with Redis, letting go of the last one takes a moment to land. */
const claimWhenFree = async () => {
  const end = Date.now() + 5_000

  for (;;) {
    const claim = await claimAgentRunForSession(owner, bot)

    if (claim || Date.now() > end) return claim
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}
/** The turn ran: its agent got what it took, and the session was let go. */
const finish = async (release: () => void) => {
  await deliverHeld({ userId: owner, sessionId: bot, inputs: [] })
  release()
  const free = await claimWhenFree()

  if (!free) throw new Error('session still held')
  free()
}
const pull = (pause: TurnPause, ms: number) =>
  store
    .turnPauses()
    .updateOne({ _id: pause._id }, { $set: { leaseUntil: new Date(Date.now() + ms) } })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a paused turn: its queue and its effects', () => {
  let conv: AgentConversation
  let delivered: TriggerRunParams[] = []
  const texts = () =>
    delivered.map((turn) =>
      (turn.messages.at(-1)?.parts ?? [])
        .map((part) => (part.type === 'text' ? part.text : ''))
        .join(''),
    )
  const deps = (over: Partial<PauseActionDeps> = {}): PauseActionDeps => ({
    ...livePauseActions(stopConversationTurn),
    released: () => {},
    ...over,
  })

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await store.setupTurnPauseIndexes()
  })

  beforeEach(async () => {
    delivered = []
    // Each test starts the queue itself, whatever another file left installed.
    installQueuedTurnStarter(null)
    config.mexericaTurnPause.enabled = true
    turnPauseStorage.durable = () => true
    await store.turnPauses().deleteMany({ teamId })
    for (const sessionId of [bot, other]) await clearPendingUserMessages(owner, sessionId)
    await agentConversations().deleteMany({ teamId })
    await agentConversations().insertMany([
      conversation(bot),
      conversation(other),
      conversation(group, { kind: 'channel', agentSessionIds: [bot, other] }),
    ])
    await teams().deleteOne({ _id: new ObjectId(teamId) })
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
    conv = (await agentConversations().findOne({ sessionId: bot }))!
    installTurnRunner({
      runAgentForTrigger: (params) => {
        delivered.push(params)

        return Promise.resolve({ status: 'paused' })
      },
    })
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

  describe('a channel’s turn leaves what the pause holds', () => {
    const timing = { pollMs: 5, timeoutMs: 2_000 }

    for (const source of CHANNELS) {
      test(`${source}: a post that waited behind a busy turn takes only channel posts with it`, async () => {
        const run = async (paused: boolean) => {
          await store.turnPauses().deleteMany({ teamId })
          await clearPendingUserMessages(owner, bot)
          const busy = await claimWhenFree()

          expect(busy).not.toBeNull()
          for (const item of [queued('mcp', 'held one'), queued(source, 'post one')])
            await enqueuePendingUserMessage(owner, bot, item)
          const { promise: waiting, resolve } = Promise.withResolvers<void>()
          const onQueued = async () => {
            resolve()
          }
          const turn = admitChannelTurn(
            { userId: owner, sessionId: bot, message: queued(source, 'post two'), onQueued },
            timing,
          )

          await waiting
          await enqueuePendingUserMessage(owner, bot, queued('mcp', 'held two'))
          if (paused) await open()
          busy?.()
          const result = await turn

          if (result.mode !== 'run') throw new Error(`mode ${result.mode}`)
          await finish(result.release)

          return result.carried.map((entry) => entry.renderedText)
        }

        expect(await run(true)).toEqual(['post one'])
        expect(await waitingTexts()).toEqual(['held one', 'held two'])
        // With nothing paused it folds the sender's messages in, as it always did.
        expect(await run(false)).toEqual(expect.arrayContaining(['held one', 'post one']))
      })

      test(`${source}: a post admitted as the busy turn ends drains only channel posts`, async () => {
        const run = async (paused: boolean) => {
          await store.turnPauses().deleteMany({ teamId })
          await clearPendingUserMessages(owner, bot)
          const busy = await claimWhenFree()

          expect(busy).not.toBeNull()
          for (const item of [fromApp('typed'), queued('mcp', 'held'), queued(source, 'post one')])
            await enqueuePendingUserMessage(owner, bot, item)
          if (paused) await open()
          const post = queued(source, 'post two')
          const active = spyOn(runAdmission, 'activeRunForSession').mockImplementation(async () => {
            if (await hasPendingUserMessage(owner, bot, post.id)) {
              busy?.()
              await new Promise((resolve) => setTimeout(resolve, 20))
            }

            return null
          })

          try {
            const result = await admitChannelTurn(
              { userId: owner, sessionId: bot, message: post },
              timing,
            )

            if (result.mode !== 'run') throw new Error(`mode ${result.mode}`)
            await finish(result.release)

            return result.carried.map((entry) => entry.renderedText)
          } finally {
            active.mockRestore()
          }
        }

        expect(await run(true)).toEqual(['post one'])
        expect(await waitingTexts()).toEqual(['typed', 'held'])
        expect(await run(false)).toEqual(['typed', 'held', 'post one'])
      })
    }

    test('a channel’s turn that starts folds in no transcript message while the pause lasts', async () => {
      const turn = { userId: owner, sessionId: bot, channelTurn: true }

      for (const item of [queued('mcp', 'held'), queued('slack', 'post')])
        await enqueuePendingUserMessage(owner, bot, item)
      const pause = await open()

      expect((await turnQueue(turn, owner)).map((entry) => entry.renderedText)).toEqual(['post'])
      expect(await waitingTexts()).toEqual(['held'])
      await store.settleTurnPause(pause._id, 'cancelled', { via: 'stop' })
      expect((await turnQueue(turn, owner)).map((entry) => entry.renderedText)).toEqual(['held'])
    })
  })

  test('a pause lookup that fails after the claim gives the session back', async () => {
    let lookups = 0

    // The lookup before the claim answers; the one after it fails.
    turnPauseStorage.durable = () => {
      if (++lookups === 2) throw new Error('lookup failed')

      return true
    }
    await expect(
      claimAgentRunOrEnqueue({ userId: owner, sessionId: bot, message: queued('slack', 'post') }),
    ).rejects.toThrow('lookup failed')
    turnPauseStorage.durable = () => true
    const free = await claimWhenFree()

    expect(free).not.toBeNull()
    free?.()
  })

  describe('a linked Slack or Telegram chat', () => {
    const notify = (external: 'slack' | 'telegram' | undefined) => {
      const channel = { sessionId: `linked-${String(external)}`, external }

      return startConversationTurn(
        { userId: owner, teamId, targetSessionId: bot, messageId: `n-${++seq}`, locale: 'en' },
        conv,
        channelNotice(channel),
        'agent.resource',
        channelNoticeSender(teamId, channel, 'linked'),
      )
    }

    for (const external of ['slack', 'telegram'] as const) {
      test(`${external}: its post wakes the Bot during the pause, takes nothing held and decides nothing`, async () => {
        for (const item of [fromApp('typed'), queued('mcp', 'held')])
          await enqueuePendingUserMessage(owner, bot, item)
        const pause = await open()
        const { status, run } = await notify(external)

        await run
        expect(status).toBe('started')
        expect(delivered).toHaveLength(1)
        expect(texts()[0]).toContain(`linked-${external}`)
        expect(await waitingTexts()).toEqual(['typed', 'held'])
        expect(await statusOf(pause)).toBe('paused')
        // The turn itself is admitted too, by the sender the server wrote.
        await admitTurnToPause({
          sessionId: bot,
          actorUserId: owner,
          byPerson: false,
          source: 'agent.resource',
          input: delivered[0]!.messages.at(-1)!,
        })
      })
    }

    test('one that queued behind a busy turn runs from the queue, ahead of what is held', async () => {
      const busy = await claimAgentRunForSession(owner, bot)

      await enqueuePendingUserMessage(owner, bot, queued('mcp', 'held'))
      expect((await notify('slack')).status).toBe('queued')
      const pause = await open()

      busy?.()
      await startQueuedTurn(owner, bot)
      expect(delivered).toHaveLength(1)
      expect(await waitingTexts()).toEqual(['held'])
      expect(await statusOf(pause)).toBe('paused')
    })

    test('the app’s own chats stay held, and so does an app message that names a linked chat', async () => {
      await open()
      expect((await notify(undefined)).status).toBe('queued')
      expect(delivered).toHaveLength(0)
      const forged = channelNoticeSender(teamId, { sessionId: 'x', external: 'slack' }, 'x')

      for (const source of ['app', 'mcp', 'agent.thread'])
        expect(await heldByPause(bot, { id: 'm', source, metadata: forged })).toBe(true)
    })
  })

  test('without a durable queue nothing is paused, announced or held', async () => {
    await open()
    turnPauseStorage.durable = () => false
    expect(turnPauseActive()).toBe(false)
    expect(turnPauseCapabilities(turnPauseActive())).toEqual({})
    expect(await pauseGate(bot)).toBeNull()
    await admitTurnToPause({ sessionId: bot, actorUserId: owner, byPerson: false, source: 'mcp' })
    const handler = async () => 1
    const wired = turnPausing({
      teamId,
      userId: owner,
      sessionId: bot,
      turnKey: 't',
      channelIds: [],
      unattended: false,
      clientCanDecide: true,
      state: () => {
        throw new Error('not read')
      },
    })

    expect(wired.permission(handler)).toBe(handler)
    await enqueuePendingUserMessage(owner, bot, queued('mcp', 'goes on'))
    await startQueuedTurn(owner, bot)
    expect(texts()).toEqual(['goes on'])
  })

  describe('a note whose author lost access while it waited', () => {
    const leaveTeam = () =>
      teams().updateOne({ _id: new ObjectId(teamId) }, {
        $pull: { members: { userId: new ObjectId(guest) } },
      } as never)
    const uninvite = (sessionId: string) =>
      agentConversations().updateOne({ sessionId }, { $set: { participantIds: [] } })

    const runs = async (sessionId: string) => {
      await startQueuedTurn(owner, sessionId)
      await startQueuedTurn(owner, sessionId)

      return texts()
    }

    for (const [name, lose] of [
      ['the team', leaveTeam],
      ['the conversation', () => uninvite(bot)],
    ] as const)
      test(`Continue: after leaving ${name} it does not run, and the queue goes on`, async () => {
        const pause = await open()

        await store.settleTurnPause(pause._id, 'resumed', { userId: guest, via: 'button' })
        await enqueuePendingUserMessage(owner, bot, note(pause, 'continue'))
        await enqueuePendingUserMessage(owner, bot, queued('mcp', 'next'))
        await lose()
        expect(await runs(bot)).toEqual(['next'])
        expect(await waitingTexts()).toEqual([])
      })

    const reassigned = async () => {
      const pause = await open({ channelId: group })

      await store.settleTurnPause(pause._id, 'reassigned', {
        userId: guest,
        via: 'button',
        targetSessionId: other,
      })
      await enqueuePendingUserMessage(owner, other, note(pause, 'reassign'))
      await enqueuePendingUserMessage(owner, other, queued('mcp', 'next'))
    }

    test('Reassign: a Bot taken out of the group meanwhile does not run it', async () => {
      await reassigned()
      await agentConversations().updateOne(
        { sessionId: group },
        { $set: { agentSessionIds: [bot] } },
      )
      expect(await runs(other)).toEqual(['next'])
    })

    test('Reassign: neither does one whose group its author can no longer read', async () => {
      await reassigned()
      await uninvite(group)
      expect(await runs(other)).toEqual(['next'])
    })

    test('with access kept both run, as the person who pressed', async () => {
      await reassigned()
      expect(await runs(other)).toEqual(['note reassign', 'next'])
      expect(delivered[0]).toMatchObject({ userId: guest, conversationOwnerUserId: owner })
    })
  })

  describe('a decision whose effect is under way', () => {
    const take = async (status: TurnPauseUnderway, over = {}) => {
      const pause = await open(over)
      const held = await store.settleTurnPause(pause._id, status, {
        userId: guest,
        via: 'button',
        ...(status === 'reassigning' ? { targetSessionId: other } : {}),
      })

      return held!
    }
    const card = async () => {
      const app = new Hono()

      app.route(
        '/',
        createTurnPauseRoutes({
          enabled: turnPauseActive,
          actions: deps(),
          identify: () => Promise.resolve({ userId: owner, teamId, human: true }),
        }),
      )
      app.onError(errorHandler)
      const response = await app.request(`/conversations/${bot}/mexerica-turn-pause`)

      return ((await response.json()) as { pause: { id: string } | null }).pause?.id ?? null
    }

    for (const status of ['resuming', 'reassigning', 'cancelling'] as const) {
      test(`${status}: the queue stays held, and if its process went away a person decides again`, async () => {
        const held = await take(status, { channelId: group })

        await enqueuePendingUserMessage(owner, bot, queued('mcp', 'held'))
        await startQueuedTurn(owner, bot)
        expect(delivered).toHaveLength(0)
        expect(await card()).toBeNull()
        await pull(held, -1)
        expect(await card()).toBe(held._id)
        expect(await store.findTurnPause(held._id)).toMatchObject({ status: 'paused' })
        await startQueuedTurn(owner, bot)
        expect(delivered).toHaveLength(0)
        expect(await waitingTexts()).toEqual(['held'])
        // The holder that comes back late changes nothing.
        expect(await store.finishTurnPause(held)).toBeNull()
        await store.reopenTurnPause(held)
        expect(await statusOf(held)).toBe('paused')
        const again = await cancelPause(conv, held._id, owner, deps({ stop: async () => {} }))

        expect(again.kind).toBe('done')
        await startQueuedTurn(owner, bot)
        expect(texts()).toEqual(['held'])
      })
    }

    test('a note that did reach its conversation is not sent again: the pause is decided', async () => {
      for (const [status, kind, sessionId] of [
        ['resuming', 'continue', bot],
        ['reassigning', 'reassign', other],
      ] as const) {
        const held = await take(status, { channelId: group })

        await enqueuePendingUserMessage(owner, sessionId, note(held, kind, owner))
        await pull(held, -1)
        expect(await card()).toBeNull()
        expect(await statusOf(held)).toBe(store.decidedStatus(status))
        const again = await continuePause(conv, held._id, owner, deps())

        expect(again.kind).toBe(status === 'resuming' ? 'already' : 'conflict')
        expect(await waitingTexts(sessionId)).toEqual([`note ${kind}`])
      }
    })

    test('Continue again after a crash puts the same note in once', async () => {
      const busy = await claimAgentRunForSession(owner, bot)
      const pause = await open()

      expect((await continuePause(conv, pause._id, guest, deps())).kind).toBe('done')
      await store
        .turnPauses()
        .updateOne({ _id: pause._id }, { $set: { status: 'paused' }, $unset: { deleteAt: '' } })
      expect((await continuePause(conv, pause._id, guest, deps())).kind).toBe('done')
      expect(await listPendingUserMessages(owner, bot)).toHaveLength(1)
      busy?.()
    })

    test('Continue runs ahead of what the pause held', async () => {
      await enqueuePendingUserMessage(owner, bot, queued('mcp', 'held'))
      const pause = await open()

      expect((await continuePause(conv, pause._id, guest, deps())).kind).toBe('done')
      for (let i = 0; i < 100 && !delivered.length; i++)
        await new Promise((resolve) => setTimeout(resolve, 5))
      expect(delivered[0]).toMatchObject({ userId: guest })
      expect(await waitingTexts()).toEqual(['held'])
      expect(await statusOf(pause)).toBe('resumed')
    })

    test('Cancel pressed on two replicas stops once, and no queued turn begins before it ends', async () => {
      const cancel = spyOn(runtime, 'cancelConversationRuntime').mockImplementation(async () => {
        await startQueuedTurn(owner, bot)
        expect(delivered).toHaveLength(0)
      })

      try {
        await enqueuePendingUserMessage(owner, bot, queued('mcp', 'held'))
        for (let i = 0; i < 10; i++) {
          cancel.mockClear()
          await store.turnPauses().deleteMany({ teamId })
          const pause = await open()
          const kinds = await Promise.all(
            [owner, guest].map((actor) => cancelPause(conv, pause._id, actor, deps())),
          )

          expect(new Set(kinds.map((entry) => entry.kind))).toEqual(new Set(['already', 'done']))
          expect(cancel).toHaveBeenCalledTimes(1)
          expect(await statusOf(pause)).toBe('cancelled')
        }
        await new Promise((resolve) => setTimeout(resolve, 20))
        await startQueuedTurn(owner, bot)
        expect(texts()).toEqual(['held'])
      } finally {
        cancel.mockRestore()
      }
    })

    test('Cancel while a channel’s turn runs asks only the paused run to stop', async () => {
      const cancel = spyOn(runtime, 'cancelConversationRuntime').mockResolvedValue(undefined)
      const request = spyOn(runStore, 'requestAgentRunCancellation').mockResolvedValue(false)
      const pause = await open()
      const channel = await admitChannelTurn({
        userId: owner,
        sessionId: bot,
        message: queued('slack', 'post'),
      })

      try {
        expect((await cancelPause(conv, pause._id, owner, deps())).kind).toBe('done')
        expect(cancel).not.toHaveBeenCalled()
        expect(request.mock.calls).toEqual([[owner, 'paused-stream']])
      } finally {
        if (channel.mode === 'run') channel.release()
        cancel.mockRestore()
        request.mockRestore()
      }
    })

    test('a person’s Stop holds the queue until it reached the runtime, as Cancel does', async () => {
      const pause = await open()
      const cancel = spyOn(runtime, 'cancelConversationRuntime').mockImplementation(async () => {
        expect(await statusOf(pause)).toBe('cancelling')
        await startQueuedTurn(owner, bot)
        expect(delivered).toHaveLength(0)
      })

      try {
        await enqueuePendingUserMessage(owner, bot, queued('mcp', 'held'))
        await stopConversationTurn(conv, { yieldToPause: true, actorUserId: guest, human: true })
        expect(cancel).toHaveBeenCalledTimes(1)
        expect(await store.findTurnPause(pause._id)).toMatchObject({
          status: 'cancelled',
          settledBy: guest,
          via: 'stop',
        })
      } finally {
        cancel.mockRestore()
      }
    })
  })

  describe('someone whose app does not show the card', () => {
    const send = (id: string) =>
      admitQueueableChat({
        body: { id: bot } as never,
        conversation: conv,
        runOwnerUserId: owner,
        userId: guest,
        streamId: `stream-${id}`,
        readOnlyResume: false,
        clientView: [{ id, role: 'user', parts: [{ type: 'text', text: 'hello' }] }],
        snapshot: undefined,
        context: { locale: 'en', localTools: false, signedIn: true } as never,
        credentialAccess: undefined,
      })

    test('carries on by writing, also when other messages wait ahead', async () => {
      await enqueuePendingUserMessage(owner, bot, queued('mcp', 'held'))
      const pause = await open()

      expect(await send('phone-1')).toEqual({ mode: 'queued' })
      expect(await store.findTurnPause(pause._id)).toMatchObject({
        status: 'resumed',
        via: 'message',
        settledBy: guest,
      })
      expect(await pauseGate(bot)).toBeNull()
    })
  })

  test('with the flag off a pause left from before holds nothing and its buttons do nothing', async () => {
    const pause = await open()
    const app = new Hono()

    config.mexericaTurnPause.enabled = false
    app.route(
      '/',
      createTurnPauseRoutes({
        enabled: turnPauseActive,
        actions: deps(),
        identify: () => Promise.resolve({ userId: owner, teamId, human: true }),
      }),
    )
    app.onError(errorHandler)
    const base = `/conversations/${bot}/mexerica-turn-pause`

    expect(await (await app.request(base)).json()).toEqual({ pause: null })
    for (const action of ['continue', 'cancel', 'reassign'])
      expect(
        (await app.request(`${base}/${pause._id}/${action}`, { method: 'POST', body: '{}' }))
          .status,
      ).toBe(404)
    expect(await statusOf(pause)).toBe('paused')
    await enqueuePendingUserMessage(owner, bot, queued('mcp', 'goes on'))
    await startQueuedTurn(owner, bot)
    expect(texts()).toEqual(['goes on'])
  })
})
