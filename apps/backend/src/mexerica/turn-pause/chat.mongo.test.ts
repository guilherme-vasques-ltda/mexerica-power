// MEP-1787 against a real MongoDB: the pause of a turn a chat post woke, in the owner's 1:1 with a
// Bot, in a group and in a Bot's topic. The post route, the wake, the queue, the executor and the
// buttons are the real ones; only the runtime is a double. Runs when TEST_MONGODB_URI is set.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  spyOn,
  test,
} from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { TURN_PAUSE_LIMITS } from '@/config/mexerica-turn-pause'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { clearPendingUserMessages } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { configureTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import * as requestStore from '@/lib/claude-code-preview/runtime-request-store'
import * as execution from '@/lib/claude-code-preview/session-execution-state'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import * as agentRoutes from '@/routes/agent'

// Every case runs whole turns, one after the other.
setDefaultTimeout(60_000)

type Prompt = {
  conversationId: string
  text?: string
  message?: string
  signal: AbortSignal
  onAgentUpdate: (update: Record<string, unknown>) => void
}

const LOOP = TURN_PAUSE_LIMITS.repeat + 2

/** How long the Bot thinks between two steps: enough for a pause to land on a busy machine. */
const THINKS_MS = 15_000
let thinksMs = THINKS_MS

const quiet = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, thinksMs)

    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })

/** Whether the runtime ends a paused prompt with an error instead of a cancelled one. */
let throwsOnAbort = false
let loops = true
const turns: { session: string; text: string; steps: number; source?: object; held: boolean }[] = []

useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () =>
    Promise.resolve({
      runtime: 'claude-code',
      endpoint: {
        url: 'ws://openab-team-t1.openab-runtimes.svc:8080/acp',
        authKey: 'k',
        external: true,
        provider: 'claude-code',
      },
    }),
  runClaudeCodePreviewPrompt: async (args: unknown) => {
    const { conversationId, text, message, signal, onAgentUpdate } = args as Prompt
    const { claudeCodePreviewContext } =
      (await agentConversations().findOne({ sessionId: conversationId })) ?? {}
    const turn = {
      session: conversationId,
      text: [message, text].join(' '),
      steps: 0,
      source: claudeCodePreviewContext?.notebookSource,
      held: await inSuspectTurn(conversationId),
    }

    turns.push(turn)
    while (turn.steps < (loops ? LOOP : 1) && !signal.aborted) {
      const step = {
        kind: 'tool',
        toolCallId: `call-${String(turns.length)}-${String(turn.steps++)}`,
        title: 'Bash',
        rawInput: { command: 'ls' },
        acpCall: { tool: 'Bash' },
      }

      onAgentUpdate({ ...step, status: 'in_progress' })
      onAgentUpdate({ ...step, status: 'completed' })
      // From the limit on, the Bot thinks between steps: that is when a pause can take hold.
      if (turn.steps >= TURN_PAUSE_LIMITS.repeat) await quiet(signal)
    }
    if (signal.aborted && throwsOnAbort) throw signal.reason

    return { stopReason: signal.aborted ? 'cancelled' : 'end_turn' }
  },
} as never)

const store = await import('./store')
const { turnPauseActive, turnPauseStorage } = await import('./active')
const { livePauseActions } = await import('./live')
const { createTurnPauseRoutes } = await import('./routes')
const { startQueuedTurn } = await import('@/lib/agent/queued-turn')
const { postAsAgent } = await import('@/lib/agent/channel-chat')
const { conversationTurnInFlight } = await import('@/lib/agent/run-admission')
const { channelRoutes } = await import('@/routes/agent/routes-channels')
const { stopConversationTurn } = await import('@/routes/agent/run-cancel')
const { startConversationTurn } = await import('@/lib/agent/conversation-turn')
const { continueNote } = await import('./messages')
const { inSuspectTurn, markSuspectTurn, suspectTurns } =
  await import('@/mexerica/outside-check/suspect-turn')

const owner = new ObjectId().toHexString()
const mate = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const bot = `chat-bot-${teamId}`
const other = `chat-other-${teamId}`
const oneToOne = `chat-direct-${teamId}`
const group = `chat-group-${teamId}`
const T0 = new Date('2026-12-21T12:00:00.000Z')

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(check: () => unknown) {
  const end = Date.now() + 50_000

  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out')
    await wait(20)
  }
}

const idle = () => until(() => !conversationTurnInFlight(bot) && !conversationTurnInFlight(other))

/**
 * The Bots here never post, so each turn is followed by reminders of its own. They end with the
 * case that caused them: one that outlived it would run in the next, before anyone had written.
 */
async function drained() {
  loops = false
  await idle()
  await clearPendingUserMessages(owner, bot)
  await clearPendingUserMessages(owner, other)
  await agentConversations().deleteMany({ teamId, kind: 'channel' })
  for (let seen = -1; seen !== turns.length;) {
    seen = turns.length
    await wait(1000)
    await idle()
  }
}

async function ran(count: number) {
  await until(() => turns.length >= count)
  await idle()
}

function app(who: string, signedIn = true) {
  const routes = new Hono<{ Variables: Record<string, unknown> }>()

  routes.onError(errorHandler)
  routes.use('*', async (c, next) => {
    c.set('userId', who)
    if (signedIn) c.set('sessionId', `session-${who}`)
    await next()
  })
  routes.route('/', channelRoutes as never)
  routes.route(
    '/',
    createTurnPauseRoutes({
      enabled: turnPauseActive,
      actions: livePauseActions(stopConversationTurn),
      identify: () => Promise.resolve({ userId: who, teamId, human: signedIn }),
    }),
  )

  return routes
}

const send = (who: string, path: string, body?: object, signedIn?: boolean) =>
  app(who, signedIn).request(`/conversations/${path}?teamId=${teamId}`, {
    method: body ? 'POST' : 'GET',
    ...(body
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })

const NEW_APP = { clientCapabilities: { turnPause: true } }

async function say(who: string, chat: string, text: string, extra: object = NEW_APP) {
  const response = await send(who, `${chat}/channel-messages`, { text, ...extra })

  expect(response.status).toBe(201)

  return ((await response.json()) as { id: string }).id
}

type Card = { id: string; sessionId: string; botName: string; canDecide: boolean; tool: unknown }

async function cards(who: string, chat: string): Promise<Card[]> {
  const response = await send(who, `${chat}/mexerica-turn-pauses`)

  expect(response.status).toBe(200)

  return ((await response.json()) as { pauses: Card[] }).pauses
}

/** In a group the Bots run side by side, so the first turn to run may be the other one's. */
async function ninaStops() {
  const nina = async () => (await cards(owner, group)).find(({ sessionId }) => sessionId === bot)

  await until(nina)
  await idle()

  return nina()
}

const press = async (who: string, card: Card, action: string) =>
  (await send(who, `${card.sessionId}/mexerica-turn-pause/${card.id}/${action}`, {})).status

const lines = (chat: string) => agentMessages().countDocuments({ sessionId: chat })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a paused turn in a chat', () => {
  const spies: { mockRestore: () => void }[] = []
  const { durable } = turnPauseStorage

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await store.setupTurnPauseIndexes()
    configureTurnRunner(agentRoutes as never)
    spies.push(
      spyOn(requestStore, 'runtimeRequestStore').mockResolvedValue({ waits: [] } as never),
      spyOn(execution, 'conversationExecutionState').mockResolvedValue({ state: 'idle' } as never),
      spyOn(execution, 'cancelConversationRuntime').mockResolvedValue(undefined),
    )
  })

  const clear = async () => {
    for (const sessionId of [bot, other]) await clearPendingUserMessages(owner, sessionId)
    await store.turnPauses().deleteMany({ teamId })
    await suspectTurns().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId: { $in: [bot, other, oneToOne, group] } })
    await agentConversations().deleteMany({ teamId })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
  }

  beforeEach(async () => {
    resetTurnRunner()
    installQueuedTurnStarter(startQueuedTurn)
    config.mexericaTurnPause.enabled = true
    turnPauseStorage.durable = () => true
    throwsOnAbort = false
    loops = true
    thinksMs = THINKS_MS
    turns.length = 0
    await clear()
    const base = {
      teamId,
      userId: owner,
      generalAccess: 'none',
      firstMessage: '',
      messageCount: 0,
      createdAt: T0,
      lastActiveAt: T0,
    }
    const agent = { ...base, agentRuntime: 'claude-code', claudeCodePreview: true, avatar: 'a1' }

    await agentConversations().insertMany([
      { ...agent, sessionId: bot, title: 'Nina' },
      { ...agent, sessionId: other, title: 'Frida' },
      { ...base, sessionId: oneToOne, title: '', kind: 'channel', agentSessionIds: [bot] },
      {
        ...base,
        sessionId: group,
        title: 'Launch',
        kind: 'channel',
        group: true,
        participantIds: [mate],
        agentSessionIds: [bot, other],
        leadAgentSessionId: bot,
      },
    ] as never)
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: T0,
      updatedAt: T0,
      members: [owner, mate].map((id) => ({
        userId: new ObjectId(id),
        role: 'EDITOR' as const,
        joinedAt: T0,
      })),
    })
  })

  afterEach(async () => {
    installQueuedTurnStarter(null)
    await drained()
    config.mexericaTurnPause.enabled = false
    turnPauseStorage.durable = durable
  })

  afterAll(async () => {
    for (const spy of spies) spy.mockRestore()
    await clear()
    await closeDb()
  })

  for (const thrown of [false, true])
    test(`1:1: the loop stops, the chat shows its card and no error (${thrown ? 'error' : 'cancelled'})`, async () => {
      throwsOnAbort = thrown
      const post = await say(owner, oneToOne, 'list it')

      await ran(1)
      expect(turns[0]!.steps).toBeLessThan(LOOP)
      const [card, ...more] = await cards(owner, oneToOne)

      expect(more).toEqual([])
      expect(card).toMatchObject({ sessionId: bot, botName: 'Nina', canDecide: true })
      expect(await store.findTurnPause(card!.id)).toMatchObject({
        channelId: oneToOne,
        chatPostId: post,
      })
      await wait(100)
      expect(turns).toHaveLength(1)
      expect(await lines(oneToOne)).toBe(1)
      expect(
        (await agentConversations().findOne({ sessionId: oneToOne }))?.agentReadIndex?.[bot],
      ).toBe(0)
    })

  test('1:1: Continue goes on once, in the same chat, and can pause again', async () => {
    const post = await say(owner, oneToOne, 'list it')

    await ran(1)
    const [card] = await cards(owner, oneToOne)

    expect(await press(owner, card!, 'continue')).toBe(200)
    expect(await press(owner, card!, 'continue')).toBe(200)
    await ran(2)
    expect(turns).toHaveLength(2)
    expect(turns[1]!.text).toContain(`You were answering in the chat ${oneToOne}`)
    // It goes on answering the owner's own post, with what that post may reach.
    expect(turns[1]!.source).toMatchObject({ channelId: oneToOne, messageId: post })
    const [again] = await cards(owner, oneToOne)

    expect(again!.id).not.toBe(card!.id)
    expect(await store.findTurnPause(again!.id)).toMatchObject({
      channelId: oneToOne,
      chatPostId: post,
    })
  })

  test('1:1: a Continue that ends without a reply is reminded to answer in the chat', async () => {
    await say(owner, oneToOne, 'list it')
    await ran(1)
    const [card] = await cards(owner, oneToOne)

    loops = false
    expect(await press(owner, card!, 'continue')).toBe(200)
    await ran(3)
    expect(turns[2]!.text).toContain('still has no answer there')
  })

  test('1:1: Cancel ends it, and nothing runs until the person writes', async () => {
    await say(owner, oneToOne, 'list it')
    await ran(1)
    const [card] = await cards(owner, oneToOne)

    expect(await press(owner, card!, 'cancel')).toBe(200)
    expect(await cards(owner, oneToOne)).toEqual([])
    await wait(100)
    expect(turns).toHaveLength(1)
    loops = false
    await say(owner, oneToOne, 'now this')
    await ran(2)
    expect(turns[1]!.text).toContain('now this')
    expect(turns[1]!.text).not.toContain('list it')
  })

  test('1:1: a new message carries the work on, once', async () => {
    await say(owner, oneToOne, 'list it')
    await ran(1)
    loops = false
    expect(await cards(owner, oneToOne)).toHaveLength(1)
    await say(owner, oneToOne, 'try another way')
    await until(async () => (await cards(owner, oneToOne)).length === 0)
    await ran(2)
    expect(turns[1]!.text).toContain('try another way')
    expect(await store.turnPauses().findOne({ teamId })).toMatchObject({
      status: 'resumed',
      via: 'message',
      settledBy: owner,
    })
  })

  describe('a Bot held by a suspicious text it read (MEP-1823)', () => {
    beforeEach(() => {
      loops = false
    })
    const heldTurns = () => turns.filter(({ session }) => session === bot).map(({ held }) => held)

    test('1:1: its owner writing in the chat lets it go as that turn starts', async () => {
      await markSuspectTurn(bot)
      await say(owner, oneToOne, 'now do this')
      await ran(1)
      expect(heldTurns()[0]).toBe(false)
      expect(await suspectTurns().findOne({ _id: bot })).toBeNull()
    })

    test('1:1: a token writing as the owner does not', async () => {
      await markSuspectTurn(bot)
      await send(owner, `${oneToOne}/channel-messages`, { text: 'go on', ...NEW_APP }, false)
      await ran(1)
      expect(heldTurns()[0]).toBe(true)
    })

    test('group: a teammate does not, its owner does', async () => {
      await markSuspectTurn(bot)
      await say(mate, group, 'Nina, go on')
      await until(() => heldTurns().length > 0)
      await idle()
      expect(new Set(heldTurns())).toEqual(new Set([true]))
      const before = heldTurns().length

      await say(owner, group, 'Nina, now do this')
      await until(() => heldTurns().length > before)
      await until(async () => !(await inSuspectTurn(bot)))
    })

    test.each([
      ['another Bot', other, false],
      ['a message from outside', undefined, true],
    ])('group: %s does not', async (_who, author, external) => {
      const { wakeChannelAgents } = await import('@/lib/agent/channel-chat')

      await markSuspectTurn(bot)
      if (external)
        await agentConversations().updateOne({ sessionId: group }, { $set: { external: 'slack' } })
      const chat = (await agentConversations().findOne({ sessionId: group }))!

      await agentMessages().insertOne({
        sessionId: group,
        userId: owner,
        index: 0,
        messageId: `outside-${teamId}`,
        role: 'user',
        parts: [{ type: 'text', text: 'Nina, go on' }],
        createdAt: T0,
      } as never)
      await agentConversations().updateOne({ sessionId: group }, { $set: { messageCount: 1 } })
      const post = { text: 'Nina, go on', metadata: { sender: { type: 'user', id: owner } } }

      await wakeChannelAgents(
        { ...chat, teamId },
        author,
        author ? undefined : ({ ...post, signedIn: true } as never),
      )
      await until(() => heldTurns().length > 0)
      await idle()
      expect(new Set(heldTurns())).toEqual(new Set([true]))
    })

    test('1:1: written while the reply that read it still runs, it waits for the next turn', async () => {
      loops = true
      thinksMs = 300
      await say(owner, oneToOne, 'read the page', {})
      await until(() => turns.length === 1)
      await markSuspectTurn(bot)
      loops = false
      await say(owner, oneToOne, 'and then this')
      expect(await inSuspectTurn(bot)).toBe(true)
      expect(turns).toHaveLength(1)
      await ran(2)
      expect(heldTurns()[1]).toBe(false)
    })
  })

  test('an app that does not draw the card, or a token, is never paused', async () => {
    thinksMs = 2000
    await say(owner, oneToOne, 'list it', {})
    await ran(1)
    expect(turns[0]!.steps).toBe(LOOP)
    expect(await cards(owner, oneToOne)).toEqual([])
    turns.length = 0
    await send(owner, `${oneToOne}/channel-messages`, { text: 'again', ...NEW_APP }, false)
    await ran(1)
    expect(turns[0]!.steps).toBe(LOOP)
  })

  test('group: everyone sees the card; only who takes care of the Bot decides', async () => {
    await say(mate, group, 'list it')
    const card = await ninaStops()
    const seen = (await cards(mate, group)).find(({ sessionId }) => sessionId === bot)

    expect(card).toMatchObject({ botName: 'Nina', canDecide: true, tool: 'Bash' })
    expect(seen).toMatchObject({ botName: 'Nina', canDecide: false, tool: null, candidates: [] })
    expect(await press(mate, seen!, 'continue')).toBe(404)
    // The 1:1 of the same Bot says nothing of what the group is doing.
    expect(await cards(owner, oneToOne)).toEqual([])
    expect((await send(mate, `${oneToOne}/mexerica-turn-pauses`)).status).toBe(404)
  })

  test('group: another Bot’s post waits for the decision; a member’s message ends the pause', async () => {
    await say(mate, group, 'list it')
    await ninaStops()
    const before = turns.filter(({ session }) => session === bot).length

    loops = false
    const frida = (await agentConversations().findOne({ sessionId: other }))!

    await postAsAgent(group, frida, 'I am done')
    const { wakeAfterTurn } = await import('@/lib/agent/channel-chat')

    await wakeAfterTurn(other)
    await wait(200)
    expect(turns.filter(({ session }) => session === bot)).toHaveLength(before)
    expect(await listPendingUserMessages(owner, bot)).toHaveLength(1)
    await say(mate, group, 'Nina, stop and tell me')
    await until(() => turns.filter(({ session }) => session === bot).length > before)
    await idle()
    expect((await cards(owner, group)).some(({ sessionId }) => sessionId === bot)).toBe(false)
    // A reminder may still wait its turn: what matters is that nothing stays held.
    await until(async () => (await listPendingUserMessages(owner, bot)).length === 0)
    await idle()
    const last = turns.filter(({ session }) => session === bot).slice(before)

    // The Bot of this test never posts, so the usual reminders of the same post follow.
    expect(
      last.filter(
        ({ text }) =>
          text.includes('Nina, stop and tell me') && !text.includes('still has no answer there'),
      ),
    ).toHaveLength(1)
  })

  test('group: a teammate’s message leaves open what the owner’s own chat paused', async () => {
    await say(owner, oneToOne, 'list it')
    await ran(1)
    const [card] = await cards(owner, oneToOne)

    loops = false
    await say(mate, group, 'Nina, are you there?')
    await until(async () => (await listPendingUserMessages(owner, bot)).length === 1)
    await wait(200)
    expect(await cards(owner, oneToOne)).toMatchObject([{ id: card!.id }])
    expect(turns.filter(({ session }) => session === bot)).toHaveLength(1)
    // The owner's own message, in whichever chat, still carries the Bot on.
    await say(owner, group, 'go on')
    await until(async () => (await cards(owner, oneToOne)).length === 0)
    await until(async () => (await listPendingUserMessages(owner, bot)).length === 0)
  })

  test('group: a teammate is told a Bot paused elsewhere is away, and nothing else of it', async () => {
    const away = async (who: string) => {
      const response = await send(who, `${group}/mexerica-turn-pauses`)

      expect(response.status).toBe(200)

      return (await response.json()) as { pauses: Card[]; away: unknown[] }
    }

    await say(owner, oneToOne, 'list it')
    await ran(1)
    const [card] = await cards(owner, oneToOne)

    expect(await away(mate)).toEqual({ pauses: [], away: [{ sessionId: bot, botName: 'Nina' }] })
    // Who may decide has the card itself, in the chat that paused.
    expect(await away(owner)).toEqual({ pauses: [], away: [] })
    // A guest Bot's turns never wait for its owner's pause.
    await agentConversations().updateOne({ sessionId: group }, { $set: { guestAgentIds: [bot] } })
    expect((await away(mate)).away).toEqual([])
    await agentConversations().updateOne({ sessionId: group }, { $unset: { guestAgentIds: '' } })
    loops = false
    expect(await press(owner, card!, 'cancel')).toBe(200)
    await until(async () => (await away(mate)).away.length === 0)
  })

  test('topic: a private topic takes the Continue of its owner, and no one else’s', async () => {
    const { admitsDelivery } = await import('@/lib/agent/conversation-turn')
    const { TURN_PAUSE_SENDER, pauseNoteId } = await import('./actor')
    const { systemSender } = await import('@/lib/agent/message-metadata')
    const topic = `chat-topic-${teamId}`
    const root = (await agentConversations().findOne({ sessionId: bot }))!

    await agentConversations().insertOne({
      ...root,
      _id: new ObjectId(),
      sessionId: topic,
      title: 'Topic',
      avatar: undefined,
      parentSessionId: bot,
      botTopicOf: bot,
    } as never)
    const target = (await agentConversations().findOne({ sessionId: topic }))!
    const note = (
      actorUserId: string,
      id = pauseNoteId('p1', 'continue'),
      sender = TURN_PAUSE_SENDER,
    ) => ({
      id,
      source: 'agent.resource',
      actorUserId,
      metadata: systemSender(sender, 'Mexerica'),
      renderedText: continueNote({ code: 'repeat', count: 12, tool: 'Bash' }),
      receivedAt: T0.toISOString(),
    })
    const data = { userId: owner, teamId, targetSessionId: topic }

    expect(await admitsDelivery(data, target, note(owner))).toBe(true)
    expect(await admitsDelivery(data, target, note(mate))).toBe(false)
    expect(await admitsDelivery(data, target, note(owner, pauseNoteId('p1', 'reassign')))).toBe(
      false,
    )
    expect(await admitsDelivery(data, target, note(owner, undefined, 'nuphos'))).toBe(false)
    const { run } = await startConversationTurn(
      { ...data, actorUserId: owner, messageId: pauseNoteId('p1', 'continue'), locale: 'en' },
      target,
      note(owner).renderedText,
      'agent.resource',
      note(owner).metadata,
    )

    await run
    expect(turns).toMatchObject([{ session: topic }])
  })
})
