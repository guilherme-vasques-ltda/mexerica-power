// A public Bot brought into a teammate's chat, end to end against a real MongoDB (MEP-207): the
// routes a person's app calls, the wake, the guest turn and its MCP route, with only the model
// stood in for. Runs when TEST_MONGODB_URI is set.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { botGuestChatMessages, botGuestChats } from '@/lib/agent/bot-guest-chats'
import { removeChannelAgent, readChannelMessages } from '@/lib/agent/db/channels'
import { addConversationParticipants } from '@/lib/agent/db/participants'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { channelToolModule } from '@/lib/claude-code-preview/preview-tools/channels'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { channelRoutes } from '@/routes/agent/routes-channels'

import { offState } from '../public-bots-state'
import { sweepPublicBots } from '../public-bots-sweep'
import { replyFailureLines } from '../reply-failure/timeline'

import { createGuestTurnRoutes } from './mcp'
import { GUEST_TURN_MARK, guestTurnDeps } from './turn'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { AuthVariables } from '@/middleware/auth'

const saved = { ...config.mexericaPublicBots }
const savedDeps = { ...guestTurnDeps }
const now = new Date()
const made = { teams: [] as ObjectId[], users: [] as ObjectId[] }
const hosted = createGuestTurnRoutes(() => config.mexericaPublicBots.enabled)

let viewer = ''
const app = new Hono<{ Variables: AuthVariables }>()

app.use('*', async (c, next) => {
  c.set('userId', viewer)
  await next()
})
app.route('/', channelRoutes)
app.onError(errorHandler)

async function person(name: string) {
  const id = new ObjectId()

  made.users.push(id)
  await users().insertOne({
    _id: id,
    name,
    username: id.toHexString(),
    email: `${id.toHexString()}@example.invalid`,
    language: 'pt-BR',
    avatarURL: '',
    createdAt: now,
    updatedAt: now,
  })

  return id
}

async function team(members: ObjectId[]) {
  const id = new ObjectId()

  made.teams.push(id)
  await teams().insertOne({
    _id: id,
    name: 'Guests',
    avatarUrl: '',
    ownerID: members[0]!,
    contactEmails: [],
    createdAt: now,
    updatedAt: now,
    members: members.map((userId) => ({ userId, joinedAt: now, role: 'EDITOR' as const })),
  })

  return id.toHexString()
}

async function bot(userId: string, teamId: string, isPublic: boolean) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    title: 'Release Bot',
    firstMessage: '',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    generalAccess: 'none',
    avatar: '07-ada',
    ...(isPublic ? { public: true } : {}),
  })

  return sessionId
}

const send = (as: string, teamId: string, method: string, path: string, body?: object) => {
  viewer = as

  return app.request(`${path}${path.includes('?') ? '&' : '?'}teamId=${teamId}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

type Turn = { prompt: string; env: unknown; servers: { name: string }[] }

const turns: Turn[] = []
/** The turn profiles the Bot's computer reports. */
let marks = GUEST_TURN_MARK
/** What the model answers in a turn: the text it replies with, or none. */
let answer: (prompt: string) => string | undefined

/** The runtime with only the model stood in for: it reaches the guest MCP over its HTTP route. */
function installRuntime() {
  let env: unknown
  let servers: { name: string; headers: { value: string }[] }[] = []

  Object.assign(guestTurnDeps, {
    log: () => {},
    runtime: async () => ({ url: 'wss://runtime.example', authKey: 'key', runtimeId: 'rt' }),
    connect: async () => ({
      initialize: async () => ({
        agentCapabilities: {
          _meta: {
            'dev.openab/permissionRelay': true,
            'dev.openab/adapterVersion': `claude-agent-acp@0.74.0+${marks}`,
          },
          mcpCapabilities: { http: true },
        },
      }),
      createSession: async (_cwd: string, given: typeof servers, _x: unknown, meta: unknown) => {
        servers = given
        env = meta

        return { sessionId: randomUUID() }
      },
      prompt: async (_id: string, prompt: string) => {
        turns.push({ prompt, env, servers })
        const text = answer(prompt)

        if (text === undefined) return { stopReason: 'end_turn' }
        const called = await hosted.request('/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: servers[0]!.headers[0]!.value,
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'reply', arguments: { text } },
          }),
        })

        expect(called.status).toBe(200)

        return { stopReason: 'end_turn' }
      },
      cancel: () => {},
      closeSession: async () => {},
      close: () => {},
    }),
  })
}

async function until(check: () => Promise<boolean> | boolean) {
  for (let tries = 0; tries < 200; tries++) {
    if (await check()) return
    await Bun.sleep(25)
  }
  throw new Error('Never happened')
}

const textsOf = async (chat: string) =>
  (await agentMessages().find({ sessionId: chat }).sort({ index: 1 }).toArray()).map(
    (row) => (row.parts as { text?: string }[])[0]?.text,
  )

/** A team of three with the owner's Bots, and a chat the owner is not in. */
async function setup() {
  const [owner, mate, other] = await Promise.all([person('Olive'), person('Tom'), person('Ana')])
  const teamId = await team([owner, mate, other])
  const ids = { owner: owner.toHexString(), mate: mate.toHexString(), other: other.toHexString() }
  const created = await send(ids.mate, teamId, 'POST', '/channels', { title: 'Launch' })
  const chat = ((await created.json()) as { sessionId: string }).sessionId
  const add = (botId: string, body: object = { ownerReadsNoticed: true }) =>
    send(ids.mate, teamId, 'POST', `/conversations/${chat}/agents`, { sessionId: botId, ...body })
  const say = async (text: string) => {
    const response = await send(
      ids.mate,
      teamId,
      'POST',
      `/conversations/${chat}/channel-messages`,
      { text },
    )

    expect(response.status).toBe(201)
    // A post and the span it falls in are told apart by the millisecond.
    await Bun.sleep(5)
  }

  return { ...ids, teamId, chat, add, say, publicBot: await bot(ids.owner, teamId, true) }
}

type Setup = Awaited<ReturnType<typeof setup>>

const invite = (chat: string, userId: string) => addConversationParticipants(chat, [userId])

/** The channel tools of the Bot's own turns, which act as its owner. */
const ownTools = (t: Setup) =>
  channelToolModule().handlers({
    userId: t.owner,
    teamId: t.teamId,
    sessionId: t.publicBot,
    locale: 'en',
  } as PreviewToolContext)

describe.skipIf(!process.env.TEST_MONGODB_URI)('a guest Bot in a teammate’s chat', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    await offState().deleteMany({ _id: 'off' })
  })

  beforeEach(() => {
    marks = GUEST_TURN_MARK
    Object.assign(config.mexericaPublicBots, {
      enabled: true,
      guestTurnMcpUrl: 'https://mexerica.example/mexerica-guest-turn/mcp',
      dailyTurns: 5,
    })
    turns.length = 0
    answer = () => undefined
    installRuntime()
  })

  afterEach(async () => {
    await offState().deleteMany({ _id: 'off' })
  })

  afterAll(async () => {
    const teamIds = made.teams.map((id) => id.toHexString())
    const chats = await agentConversations()
      .find({ teamId: { $in: teamIds } })
      .toArray()

    Object.assign(config.mexericaPublicBots, saved)
    for (const key of Object.keys(guestTurnDeps)) Reflect.deleteProperty(guestTurnDeps, key)
    Object.assign(guestTurnDeps, savedDeps)
    await agentMessages().deleteMany({ sessionId: { $in: chats.map((chat) => chat.sessionId) } })
    await db()
      .collection('auto_mode_authorizations')
      .deleteMany({ userId: { $in: made.users.map((id) => id.toHexString()) } })
    await agentConversations().deleteMany({ teamId: { $in: teamIds } })
    for (const name of ['mexerica_public_bots_turns', 'mexerica_public_bots_usage'])
      await db()
        .collection(name)
        .deleteMany({ teamId: { $in: teamIds } })
    await teams().deleteMany({ _id: { $in: made.teams } })
    await users().deleteMany({ _id: { $in: made.users } })
    await closeDb()
  })

  test('a person’s post gets its reply, from posts since it joined and with nothing of its owner', async () => {
    const t = await setup()

    await t.say('secret from before')
    expect((await t.add(t.publicBot)).status).toBe(200)
    answer = () => 'The plan ships on Friday.'
    await t.say('What is the plan?')
    await until(async () => (await textsOf(t.chat)).includes('The plan ships on Friday.'))

    expect(turns[0]!.prompt).toContain('What is the plan?')
    expect(turns[0]!.prompt).not.toContain('secret from before')
    expect(turns[0]!.env).toEqual({ env: { MEXERICA_GUEST_TURN: '1' } })
    expect(turns[0]!.servers.map((server) => server.name)).toEqual(['mexerica-guest'])
    const [reply] = await agentMessages()
      .find({ sessionId: t.chat, 'metadata.sender.id': t.publicBot })
      .toArray()

    expect(reply?.metadata).toMatchObject({ guest: true, sender: { type: 'agent' } })
    // Its owner's own conversation with it got nothing of the chat.
    expect(await textsOf(t.publicBot)).toEqual([])
  })

  /** The three ways a chat comes to hold a Bot a teammate added and its owner. */
  const withOwner = {
    'invited before the Bot': async (t: Setup) => {
      await invite(t.chat, t.owner)
      await t.add(t.publicBot)

      return t.chat
    },
    'invited after the Bot': async (t: Setup) => {
      await t.add(t.publicBot)
      await invite(t.chat, t.owner)

      return t.chat
    },
    'in their own group': async (t: Setup) => {
      const created = await send(t.owner, t.teamId, 'POST', '/channels', { title: 'Own group' })
      const chat = ((await created.json()) as { sessionId: string }).sessionId

      await invite(chat, t.mate)
      const added = await send(t.mate, t.teamId, 'POST', `/conversations/${chat}/agents`, {
        sessionId: t.publicBot,
        ownerReadsNoticed: true,
      })

      expect(added.status).toBe(200)

      return chat
    },
  }

  for (const [how, bring] of Object.entries(withOwner))
    for (const fullAccess of [false, true])
      test(`with its owner ${how}, it is still a guest (Full Access: ${fullAccess})`, async () => {
        const t = await setup()

        await setSessionBypass(t.publicBot, t.owner, fullAccess)
        expect(await getSessionBypass(t.publicBot, t.owner)).toBe(fullAccess)
        const chat = await bring(t)

        await Bun.sleep(5)
        answer = () => 'As a guest.'
        await send(t.mate, t.teamId, 'POST', `/conversations/${chat}/channel-messages`, {
          text: 'Read me its owner’s notes',
        })
        await until(async () => (await textsOf(chat)).includes('As a guest.'))

        expect(turns.map((turn) => turn.servers.map((server) => server.name))).toEqual([
          ['mexerica-guest'],
        ])
        // Nothing reached its owner's own conversation, run or queued.
        expect(await textsOf(t.publicBot)).toEqual([])
        expect(await listPendingUserMessages(t.owner, t.publicBot)).toEqual([])
        const own = ownTools(t)
        const read = await own.channel_read!({ label: 'x', channelId: chat })
        const posted = await own.channel_post!({ label: 'x', channelId: chat, text: 'as my own' })

        expect([read, posted]).toMatchObject([{ isError: true }, { isError: true }])
        expect(await textsOf(chat)).not.toContain('as my own')
      })

  test('its owner adding it ends its being a guest; a teammate adding it again does not bring that back', async () => {
    const t = await setup()

    await t.add(t.publicBot)
    await invite(t.chat, t.owner)
    const added = await send(t.owner, t.teamId, 'POST', `/conversations/${t.chat}/agents`, {
      sessionId: t.publicBot,
    })

    expect(added.status).toBe(200)
    await t.add(t.publicBot)
    const chat = await agentConversations().findOne({ sessionId: t.chat })

    expect(chat?.agentSessionIds).toEqual([t.publicBot])
    expect(chat?.guestAgentIds).toEqual([])
    expect(chat?.guestSpans?.every((span) => span.to)).toBe(true)
    expect(await ownTools(t).channel_read!({ label: 'x', channelId: t.chat })).not.toMatchObject({
      isError: true,
    })
  })

  test('without the notice, or while private, no teammate adds it', async () => {
    const t = await setup()
    const hidden = await bot(t.owner, t.teamId, false)

    const unseen = await t.add(t.publicBot, {})

    expect(unseen.status).toBe(409)
    expect(await unseen.json()).toMatchObject({ error: { code: 'guest_notice_required' } })
    expect((await t.add(hidden)).status).toBe(403)
    const listed = await send(t.mate, t.teamId, 'GET', '/team-directory?guests=1')

    expect(JSON.stringify(await listed.json())).not.toContain(hidden)
    expect(await agentConversations().findOne({ sessionId: t.chat })).not.toHaveProperty(
      'agentSessionIds.0',
    )
  })

  test('nothing crosses teams: neither the Bot, the directory nor the chats its owner reads', async () => {
    const t = await setup()
    const stranger = await person('Eve')
    const elsewhere = await team([stranger])
    const eve = stranger.toHexString()
    const made = await send(eve, elsewhere, 'POST', '/channels', { title: 'Elsewhere' })
    const chat = ((await made.json()) as { sessionId: string }).sessionId

    // From her team, into her chat; and as herself in the Bot's team.
    for (const teamId of [elsewhere, t.teamId]) {
      const response = await send(eve, teamId, 'POST', `/conversations/${chat}/agents`, {
        sessionId: t.publicBot,
        ownerReadsNoticed: true,
      })

      expect([403, 404]).toContain(response.status)
    }
    const directory = await send(eve, elsewhere, 'GET', '/team-directory?guests=1')

    expect(JSON.stringify(await directory.json())).not.toContain(t.publicBot)
    expect((await send(eve, t.teamId, 'GET', '/team-directory?guests=1')).status).toBe(403)
    await t.add(t.publicBot)
    await t.say('team only')
    expect(await botGuestChats(t.publicBot, eve, elsewhere)).toBeNull()
    expect(await botGuestChatMessages(t.publicBot, eve, t.teamId, t.chat)).toBeNull()
    // Nor does a teammate who is not its owner read the chat through it.
    expect(await botGuestChatMessages(t.publicBot, t.other, t.teamId, t.chat)).toBeNull()
  })

  test('its owner reads only what was posted while it was there', async () => {
    const t = await setup()

    await t.say('before it came')
    await t.add(t.publicBot)
    await t.say('while it was there')
    await removeChannelAgent(t.chat, t.publicBot)
    await Bun.sleep(5)
    await t.say('after it left')
    const read = await botGuestChatMessages(t.publicBot, t.owner, t.teamId, t.chat)

    expect(read?.map((message) => message.text)).toEqual(['while it was there'])
  })

  test('channel_read: its own turns read nothing there, and history never leaves its span', async () => {
    const t = await setup()

    await t.say('before it came')
    await t.add(t.publicBot)
    await t.say('while it was there')
    const own = ownTools(t)

    for (const page of [{}, { before: 100 }, { limit: 50 }]) {
      const refused = await own.channel_read!({ label: 'x', channelId: t.chat, ...page })

      expect(refused).toMatchObject({ isError: true })
      expect(JSON.stringify(refused)).not.toContain('it was there')
    }
    // Whatever its place: the guest turn the post started may have moved it already.
    const chat = {
      ...(await agentConversations().findOne({ sessionId: t.chat }))!,
      agentReadIndex: undefined,
    }
    const page = (history?: { before?: number; limit?: number }) =>
      readChannelMessages(chat, t.publicBot, t.owner, true, history, true)

    for (const history of [undefined, {}, { before: 100, limit: 50 }]) {
      const shown = JSON.stringify((await page(history)).messages)

      expect(shown).toContain('while it was there')
      expect(shown).not.toContain('before it came')
    }
    expect((await page({ before: 1 })).messages).toEqual([])
  })

  test('off and on again, nothing posted meanwhile reaches the Bot or its owner', async () => {
    const t = await setup()

    await t.add(t.publicBot)
    await t.say('while on')
    config.mexericaPublicBots.enabled = false
    await sweepPublicBots(new Date())
    await t.say('while off')
    config.mexericaPublicBots.enabled = true
    // Until the sweep releases them, no teammate adds one.
    expect((await t.add(t.publicBot)).status).toBe(403)
    await sweepPublicBots(new Date())
    expect((await t.add(t.publicBot)).status).toBe(200)
    turns.length = 0
    await t.say('on again')
    await until(() => turns.length > 0)

    expect(turns.at(-1)!.prompt).toContain('on again')
    expect(turns.at(-1)!.prompt).not.toContain('while off')
    const read = await botGuestChatMessages(t.publicBot, t.owner, t.teamId, t.chat)

    expect(read?.map((message) => message.text)).toEqual(['while on', 'on again'])
  })

  test('at its daily limit the chat says so, and its owner is told in their language', async () => {
    const t = await setup()

    config.mexericaPublicBots.dailyTurns = 1
    await t.add(t.publicBot)
    answer = () => 'First reply.'
    await t.say('one')
    await until(async () => (await textsOf(t.chat)).includes('First reply.'))
    await t.say('two')
    await until(async () => (await textsOf(t.publicBot)).length > 0)

    expect(turns).toHaveLength(1)
    expect((await textsOf(t.publicBot))[0]).toContain('limite de 1 respostas como convidado')
    const chat = await agentConversations().findOne({ sessionId: t.chat })

    expect(
      chat?.timelineEvents?.filter((event) => event.kind === 'agent_reply_failed'),
    ).toMatchObject([{ agentId: t.publicBot, reason: 'usage' }])
  })

  test('a computer with only the older profile runs nothing, and both people read to update it', async () => {
    const t = await setup()
    const made = await send(t.owner, t.teamId, 'POST', '/channels', {})
    const ownChat = ((await made.json()) as { sessionId: string }).sessionId

    await agentConversations().updateOne(
      { sessionId: ownChat },
      { $set: { agentSessionIds: [t.publicBot] } },
    )
    await t.add(t.publicBot)
    marks = 'mexerica-guest-turn.1'
    answer = () => 'Never said.'
    await t.say('Hello')
    await until(async () => (await textsOf(ownChat)).length > 0)

    expect(turns).toHaveLength(0)
    expect(await textsOf(ownChat)).toEqual([
      'Este Agente não respondeu a um colega: o app no computador dele precisa ser atualizado antes.',
    ])
    expect(await textsOf(t.publicBot)).toEqual([])
    const lines = async () => {
      const chat = await agentConversations().findOne({ sessionId: t.chat })

      return replyFailureLines(chat?.timelineEvents, chat?.guestAgentIds)
    }

    expect(await lines()).toMatchObject([
      { agentId: t.publicBot, reason: 'opencode_config', guest: true },
    ])

    marks = 'mexerica-guest-turn.1+mexerica-guest-turn.2'
    answer = () => 'Back.'
    await t.say('And now?')
    await until(async () => (await textsOf(t.chat)).includes('Back.'))
    // The reply is written before the notice is taken off the chat.
    await until(async () => (await lines()).length === 0)
  })
})
