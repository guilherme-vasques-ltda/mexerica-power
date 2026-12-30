// MEP-1768 against a real MongoDB: who hears of a run that found nothing new, in the automation's
// own conversation and in a Bot's chat. Runs when TEST_MONGODB_URI is set.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  setDefaultTimeout,
} from 'bun:test'
import { ObjectId } from 'mongodb'

import { postAsAgent } from '@/lib/agent/channel-chat'
import { runTurn } from '@/lib/agent/conversation-turn'
import { clearConversationPreviewTurn } from '@/lib/agent/db/conversations-runtime'
import { setupAgentIndexes } from '@/lib/agent/db/events'
import { conversationReadState } from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { buildPendingUserMessage, clearPendingUserMessages } from '@/lib/agent/pending-messages'
import { plans } from '@/lib/agent/plans/collections'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { deliverToTargetSession } from '@/lib/agent/trigger-executor'
import { getTrigger, listTriggers, updateTrigger } from '@/lib/agent/trigger-service'
import { triggerHistory } from '@/lib/agent/trigger-history'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { recordNewsDelivery } from './delivery'
import { NO_NEWS_TOOL } from './tool-name'
import { newsOnlyToolModule } from './tool'
import { noNewsReason, openNewsTurn } from './turn'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

useIdentity({
  getTeamMembership: async () => ({ role: 'ADMIN' }),
  getTeamMembers: async () => [],
  signNuphosToken: () => 'test-token',
})

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const BOT = `bot-${OWNER}`
const TASK = `task-${OWNER}`
const CHAT = `chat-${OWNER}`
const TRIGGER = new ObjectId()
const REASON = 'Olhei os pedidos: nenhum novo.'

const context = (sessionId: string): PreviewToolContext => ({
  userId: OWNER,
  teamId: TEAM,
  sessionId,
  turnKey: 'turn',
  callerTurnKey: 'turn',
  locale: 'pt-BR',
})

/** What the agent does in the turn a fire starts; answers what the tool said, when it called it. */
let agent: (sessionId: string) => Promise<unknown>
let eligible: boolean[] = []

async function noNews(sessionId: string) {
  const ctx = context(sessionId)
  const tool = (await newsOnlyToolModule(ctx)).handlers(ctx)[NO_NEWS_TOOL]

  return tool?.({ reason: REASON })
}

const conversation = async (sessionId: string) =>
  (await agentConversations().findOne({ sessionId }))!
const unread = async (sessionId: string) =>
  conversationReadState(await conversation(sessionId)).unread
const stored = async () => (await agentTriggers().findOne({ _id: TRIGGER }))!
const runs = async () =>
  ((await stored()).newsRuns ?? []).map(({ result, reason }) => ({
    ...(result ? { result } : {}),
    ...(reason ? { reason } : {}),
  }))

async function automation(target: string, fields: Partial<AgentTrigger> = { notifyMode: 'news' }) {
  await agentTriggers().deleteMany({ _id: TRIGGER })
  await agentTriggers().insertOne({
    _id: TRIGGER,
    userId: OWNER,
    teamId: TEAM,
    name: 'Pedidos',
    triggerType: 'cron',
    cronExpression: '0 9 * * *',
    messageTemplate: 'Veja se há pedidos novos.',
    targetSessionId: target,
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...fields,
  })
}

setDefaultTimeout(20_000)
let fires = 0

async function fire(target: string, id?: string, waitMs = 10_000) {
  fires += 1
  const fireId = id ?? `fire-${String(fires)}`
  const { run } = await deliverToTargetSession(
    await stored(),
    await conversation(target),
    'Veja se há pedidos novos.',
    { outside: [], fireId, trigger: { id: TRIGGER.toHexString(), kind: 'scheduled' } },
  )

  await run
  // A chat's wake runs on its own: wait for its turn to be settled.
  const until = Date.now() + waitMs

  while (Date.now() < until && (await runs()).some((entry) => !entry.result)) await Bun.sleep(20)
  await Bun.sleep(150)
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('an automation that speaks only on news', () => {
  beforeAll(async () => {
    await connectDb()
    await setupAgentIndexes()
  })
  beforeEach(async () => {
    eligible = []
    const base = {
      userId: OWNER,
      teamId: TEAM,
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    }

    await agentConversations().insertMany([
      { ...base, sessionId: TASK, title: 'Tarefa' },
      { ...base, sessionId: BOT, title: 'Lia', avatar: 'a' },
      {
        ...base,
        sessionId: CHAT,
        title: 'Lia',
        kind: 'channel',
        agentSessionIds: [BOT],
        agentReadIndex: { [BOT]: -1 },
      },
    ] as never)
    installTurnRunner({
      hasActiveAgentRunForSession: async () => false,
      claimAgentRunForSession: async () => () => {},
      claimAgentRunOrEnqueue: async () =>
        ({ mode: 'run', release: () => {}, carried: [] }) as never,
      runAgentForTrigger: async ({ sessionId, messages, origin }) => {
        const turn = { sessionId, teamId: TEAM, turnKey: 'turn' }
        const since = new Date()

        await agentConversations().updateOne(
          { sessionId },
          {
            $set: { claudeCodePreviewContext: { activeTurnKey: 'turn', activeTurnOrigin: origin } },
          },
        )
        const last = messages.findLastIndex((message) => message.role !== 'user')

        eligible.push(await openNewsTurn(turn, origin ?? 'user', messages.slice(last + 1)))
        await agent(sessionId)
        const reason = await noNewsReason({ ...turn, userId: OWNER }, since)

        await clearConversationPreviewTurn(sessionId, TEAM, 'turn')

        return {
          status: 'completed',
          finishReason: 'stop',
          ranToEnd: true,
          ...(reason ? { noNews: reason } : {}),
        }
      },
    })
  })
  afterEach(async () => {
    resetTurnRunner()
    for (const id of [TASK, BOT]) await clearPendingUserMessages(OWNER, id)
    await agentConversations().deleteMany({ sessionId: { $in: [TASK, BOT, CHAT] } })
    await agentMessages().deleteMany({ sessionId: { $in: [TASK, BOT, CHAT] } })
    await agentTriggers().deleteMany({ _id: TRIGGER })
    await triggerHistory().deleteMany({ triggerId: TRIGGER.toHexString() })
  })
  afterAll(closeDb)

  test("a Bot's chat: no news leaves it read, and the run keeps the reason", async () => {
    await automation(CHAT)
    agent = noNews
    await fire(CHAT)

    expect(eligible).toEqual([true])
    expect(await unread(CHAT)).toBe(false)
    expect(await runs()).toEqual([{ result: 'no-news', reason: REASON }])
  })

  test("a Bot's chat: the fire alone marks nothing; the Bot's post marks it once", async () => {
    await automation(CHAT)
    let before = true

    agent = async () => {
      before = await unread(CHAT)
      await postAsAgent(CHAT, await conversation(BOT), 'Chegou o pedido 1023.')
    }
    await fire(CHAT)

    expect(before).toBe(false)
    expect((await conversation(CHAT)).activitySeq).toBe(1)
    expect(await runs()).toEqual([{ result: 'news' }])
  })

  test('what the Bot already posted stays, and counts as news', async () => {
    await automation(CHAT)
    agent = async (sessionId) => {
      await postAsAgent(CHAT, await conversation(BOT), 'Chegou o pedido 1023.')
      await noNews(sessionId)
    }
    await fire(CHAT)

    expect(await unread(CHAT)).toBe(true)
    expect(await runs()).toEqual([{ result: 'news' }])
  })

  test('a confirmed post keeps its other conversation while the original routine remains quiet', async () => {
    await automation(TASK)
    agent = async (sessionId) => {
      const channel = await conversation(CHAT)
      const wrong = {
        ...context(sessionId),
        callerTurnKey: 'old',
        callerTurnOrigin: 'trigger' as const,
      }
      const verified = { ...context(sessionId), callerTurnOrigin: 'trigger' as const }

      await recordNewsDelivery(verified, channel, 'post-that-was-not-saved')
      const id = (await postAsAgent(
        CHAT,
        await conversation(BOT),
        'Uma atualização.',
        [],
        undefined,
        undefined,
        sessionId,
      ))!

      await recordNewsDelivery(wrong, channel, id)
      expect((await stored()).newsRuns?.[0]?.receiptChannelId).toBeUndefined()
      await recordNewsDelivery(verified, channel, id)
      await noNews(sessionId)
    }
    await fire(TASK)

    const actor = { userId: OWNER, teamId: TEAM }

    expect(await getTrigger(TRIGGER.toHexString(), actor)).toMatchObject({
      newsRuns: [{ result: 'no-news', delivery: { sessionId: CHAT, title: 'Lia' } }],
    })
    await agentConversations().updateOne({ sessionId: CHAT }, { $set: { archivedAt: new Date() } })
    const unavailable = await getTrigger(TRIGGER.toHexString(), actor)

    expect(unavailable.newsRuns?.[0]).toMatchObject({ result: 'no-news' })
    expect(unavailable.newsRuns?.[0]?.delivery).toBeUndefined()
    expect(unavailable.newsRuns?.[0]).not.toHaveProperty('receiptChannelId')
  })

  test('only the person can open a receipt, and only while they can read its conversation', async () => {
    await automation(TASK, {
      notifyMode: 'news',
      newsRuns: [{ id: 'fire', at: new Date(), receiptChannelId: CHAT }],
    })
    await agentConversations().updateOne(
      { sessionId: CHAT },
      {
        $set: {
          userId: new ObjectId().toHexString(),
          group: true,
          generalAccess: 'none',
          participantIds: [OWNER],
        },
      },
    )
    const actor = { userId: OWNER, teamId: TEAM }
    const run = async (viewer: typeof actor & { agentCaller?: true }) => {
      const read = await getTrigger(TRIGGER.toHexString(), viewer)
      const [listed] = await listTriggers(viewer)

      return [read.newsRuns?.[0]?.delivery, listed?.newsRuns?.[0]?.delivery]
    }
    const delivery = { sessionId: CHAT, title: 'Lia' }

    expect(await run(actor)).toEqual([delivery, delivery])
    expect(await run({ ...actor, agentCaller: true })).toEqual([undefined, undefined])
    await agentConversations().updateOne({ sessionId: CHAT }, { $pull: { participantIds: OWNER } })
    expect(await run(actor)).toEqual([undefined, undefined])
  })

  test('a Bot that ends without a word or the call leaves its chat unread', async () => {
    await automation(CHAT)
    agent = async () => {}
    await fire(CHAT)

    expect(await unread(CHAT)).toBe(true)
    expect(await runs()).toEqual([{ result: 'news' }])
  })

  test('a run that breaks leaves the chat unread and is kept as failed', async () => {
    await automation(CHAT)
    agent = async () => {
      throw new Error('The agent stopped.')
    }
    await fire(CHAT)

    expect(await unread(CHAT)).toBe(true)
    expect(await runs()).toEqual([{ result: 'failed' }])
  })

  test('a chat whose Bot cannot take the fire is marked at once', async () => {
    await automation(CHAT)
    await agentConversations().updateOne({ sessionId: BOT }, { $set: { archivedAt: new Date() } })
    agent = noNews
    await fire(CHAT, undefined, 0)

    expect(eligible).toEqual([])
    expect(await unread(CHAT)).toBe(true)
  })

  test("a person's post that came with the fire makes it an ordinary turn", async () => {
    await automation(CHAT)
    const shown = systemSender(`channel:${CHAT}`, 'Lia')
    const post = {
      id: 'fire',
      sender: { type: 'system' as const, id: `trigger:${TRIGGER.toHexString()}`, displayName: 'P' },
      text: 'Veja se há pedidos novos.',
    }
    const turn = { sessionId: BOT, teamId: TEAM, turnKey: 'turn' }

    await agentConversations().updateOne(
      { sessionId: BOT },
      { $set: { claudeCodePreviewContext: { activeTurnKey: 'turn' } } },
    )
    const notice = (more: number) => [
      { id: 'n', metadata: { ...shown, channelPost: { ...post, more } } },
    ]

    expect(await openNewsTurn(turn, 'trigger', notice(1))).toBe(false)
    expect(await openNewsTurn(turn, 'trigger', notice(0))).toBe(true)
    expect(await openNewsTurn(turn, 'user', notice(0))).toBe(false)
  })

  test('its own conversation: the turn may end quietly, and says so to its caller', async () => {
    await automation(TASK)
    agent = noNews
    await fire(TASK)

    expect(eligible).toEqual([true])
    expect(await runs()).toEqual([{ result: 'no-news', reason: REASON }])
  })

  test('a message of a person in the same turn keeps it ordinary, and the call is refused', async () => {
    await automation(TASK)
    let said: unknown

    agent = async (sessionId) => {
      said = await noNews(sessionId)
    }
    await runTurn(
      { userId: OWNER, teamId: TEAM, targetSessionId: TASK } as never,
      await conversation(TASK),
      'agent.resource',
      [
        buildPendingUserMessage({
          renderedText: 'Veja se há pedidos novos.',
          source: 'agent.resource',
          actorUserId: OWNER,
          metadata: systemSender(`trigger:${TRIGGER.toHexString()}`, 'Pedidos'),
        }),
        buildPendingUserMessage({ renderedText: 'E o estoque?', source: 'slack' }),
      ],
    )

    expect(eligible).toEqual([false])
    expect(JSON.stringify(said)).toContain('Not recorded')
  })

  test('a question left for the owner is never hidden', async () => {
    await automation(TASK)
    agent = async (sessionId) => {
      await agentConversations().updateOne({ sessionId }, {
        $set: {
          inputRequests: [
            { id: 'q', question: 'Compro mais?', askedAt: new Date(), status: 'open' },
          ],
        },
      } as never)
      await noNews(sessionId)
    }
    await fire(TASK)

    expect(await runs()).toEqual([{ result: 'news' }])
  })

  test('a plan left for approval is never hidden', async () => {
    await automation(TASK)
    agent = async (sessionId) => {
      await plans().insertOne({
        teamId: TEAM,
        createdBy: OWNER,
        sourceConversationId: sessionId,
        status: 'proposed',
        number: 7,
        updatedAt: new Date(),
      } as never)
      await noNews(sessionId)
    }
    await fire(TASK)
    await plans().deleteMany({ teamId: TEAM })

    expect(await runs()).toEqual([{ result: 'news' }])
  })

  test('an automation without the switch is as before, tool included', async () => {
    await automation(CHAT, {})
    agent = async (sessionId) => {
      expect((await newsOnlyToolModule(context(sessionId))).definitions).toEqual([])
    }
    await fire(CHAT)
    // No run is recorded without the switch, so `fire` has nothing to wait for.
    const until = Date.now() + 5000

    while (Date.now() < until && eligible.length === 0) await Bun.sleep(20)
    await Bun.sleep(150)

    expect(eligible).toEqual([false])
    expect(await unread(CHAT)).toBe(true)
    expect((await stored()).newsRuns).toBeUndefined()
  })

  test('the same fire delivered twice is one run in the history', async () => {
    await automation(CHAT)
    agent = noNews
    await fire(CHAT, 'same')
    await fire(CHAT, 'same')

    expect(await runs()).toEqual([{ result: 'no-news', reason: REASON }])
  })

  test('the switch is set, read, kept by an edit that does not name it, and recorded', async () => {
    await automation(TASK, {})
    const id = TRIGGER.toHexString()
    const actor = { userId: OWNER, teamId: TEAM }

    expect((await getTrigger(id, actor)).notifyMode).toBe('always')
    await updateTrigger(id, actor, { notifyMode: 'news' })
    await updateTrigger(id, actor, { name: 'Pedidos da loja' })
    expect(await getTrigger(id, actor)).toMatchObject({
      name: 'Pedidos da loja',
      notifyMode: 'news',
    })
    const changes = await triggerHistory().find({ triggerId: id }).sort({ at: 1 }).toArray()

    expect(changes[0]?.after?.notifyMode).toBe('news')
    await updateTrigger(id, actor, { notifyMode: 'always' })
    expect((await stored()).notifyMode).toBe('always')
  })
})
