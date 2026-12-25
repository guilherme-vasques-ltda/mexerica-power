import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { addChannelAgent } from '@/lib/agent/db/bot-membership'
import { inviteConversationParticipants, setGeneralAccess } from '@/lib/agent/db/participants'
import { closeDb, connectDb } from '@/lib/db'
import { discordAgentThreads } from '@/lib/discord/store'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { slackAgentThreads } from '@/lib/slack/agent-bot/collections'
import { persistPreviewTurnContext } from '@/routes/agent/chat-preview-prepare'
import { agentRuns, createAgentRun } from '@/routes/agent/run-registry'

import { markedBots, pluginMarkedBots } from '../plugins/private-bots'

import { disconnectAccount, listForPerson, setAccountBot } from './connections'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { fakeProvider } from './provider.fixture'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import { createOfficialMcpProxyHandler } from './proxy'
import { officialMcpClients, officialMcpConnections, officialMcpPending } from './store'

import type { OAuthFetch } from './oauth'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const provider = OFFICIAL_MCP_PROVIDERS.confluence
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const conversation = new ObjectId().toHexString()
const bot = new ObjectId().toHexString()
const chat = new ObjectId().toHexString()
const group = new ObjectId().toHexString()
const initiator = 'i'.repeat(43)
const settings = config.mexericaOfficialMcp
const publicUrl = config.agent.publicBackendUrl
const LINK = 'https://acme.atlassian.net/wiki/spaces/DOCS/pages/123456/Plano'

type Rpc = { id?: number; method: string; params?: Record<string, unknown> }
type Sent = Rpc & { bearer: string; session: string | null }

/** As Atlassian answered a real account on 2026-12-25, with invented values. */
const pageAnswer = (change: object = {}) => ({
  data: {
    id: '123456',
    type: 'page',
    title: 'Plano',
    status: 'current',
    spaceId: '77',
    snapshotToken: 'v:3',
    detail: 'full',
    metadata: { authorId: 'Pessoa Fictícia', version: { number: 3 } },
    body: {
      format: 'markdown',
      value: '# Plano\nTexto <b>fictício</b>.',
      lostFeatures: ['ac:image'],
    },
    ...change,
  },
})

/** Atlassian's server, with invented pages: a session, then answers as events. */
function atlassian() {
  const base = fakeProvider(provider)
  const state = {
    sent: [] as Sent[],
    page: pageAnswer() as unknown,
    calls: [] as (() => Response | Promise<Response>)[],
    status: 200,
  }
  const event = (id: number | undefined, value: unknown, headers = {}) =>
    new Response(
      `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, ...(value as object) })}\n\n`,
      {
        headers: { 'content-type': 'text/event-stream', ...headers },
      },
    )
  const text = (value: string, isError = false) => ({
    result: { content: [{ type: 'text', text: value }], ...(isError ? { isError } : {}) },
  })
  const fetchImpl = (async (url: string, init: Parameters<OAuthFetch>[1] = {}) => {
    if (url !== provider.resource) return base.fetch(url, init)
    const rpc = JSON.parse(new TextDecoder().decode(init.body as never)) as Rpc
    const headers = new Headers(init.headers)

    state.sent.push({
      ...rpc,
      bearer: headers.get('authorization') ?? '',
      session: headers.get('mcp-session-id'),
    })
    if (state.status !== 200)
      return new Response('{}', { status: state.status, headers: { 'retry-after': '22' } })
    if (rpc.method === 'initialize')
      return event(
        rpc.id,
        { result: { protocolVersion: '2025-06-18' } },
        { 'mcp-session-id': 's1' },
      )
    if (rpc.id === undefined) return new Response(null, { status: 202 })

    return state.calls.shift()?.() ?? event(rpc.id, text(JSON.stringify(state.page)))
  }) as unknown as OAuthFetch

  return { fetch: fetchImpl, approve: base.approve, oauth: base.state, state, event, text }
}

let fake: ReturnType<typeof atlassian>
let serial = 0

const deps = () => ({ fetch: fake.fetch })
const person = { teamId, userId, provider: provider.id }
const calls = () => fake.state.sent.filter(({ method }) => method === 'tools/call')

async function signIn(target?: { kind: 'add' }) {
  const started = await startSignIn({ ...person, initiator, ...(target ? { target } : {}) }, deps())
  const back = await finishCallback(provider.id, fake.approve(started.authorizeUrl), deps())

  if (!('code' in back)) throw new Error(back.error)

  return completeSignIn({ ...person, state: back.state, code: back.code, initiator }, deps())
}

/** Connects an account and lets the Bot use it. */
async function connect() {
  const account = await signIn()

  await setAccountBot({ ...person, connection: account.id, botId: bot, allowed: true })

  return account
}

function send(connection: string, body: unknown, sessionId = bot, user = userId) {
  const app = new Hono<{ Variables: { agent: never; teamId: string } }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('agent', { userId: user, sessionId } as never)
    c.set('teamId', teamId)
    await next()
  })
  app.post(
    '/official-mcp/:provider/:connection',
    createOfficialMcpProxyHandler({
      ...deps(),
      upstream: fake.fetch as never,
      membership: (async () => ({ role: 'MEMBER' })) as never,
    }) as never,
  )

  return app.request(`/official-mcp/confluence/${connection}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const rpc = (method: string, params?: object) => ({ jsonrpc: '2.0', id: 7, method, params })
const open = (args: object) => rpc('tools/call', { name: 'getConfluenceContent', arguments: args })

async function read(connection: string, link = LINK, sessionId = bot) {
  const response = await send(connection, open({ content_url: link }), sessionId)
  const reply = (await response.json()) as {
    result: { content: { text: string }[]; isError?: boolean }
  }

  expect(response.status).toBe(200)

  return { text: reply.result.content[0]!.text, isError: reply.result.isError === true }
}

/** The turn that answers a message, as the server records it. */
async function answering(
  messageId: string,
  { sessionId = bot, channelId = chat, live = messageId } = {},
) {
  await agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        claudeCodePreviewContext: {
          notebookSource: { messageId, streamId: messageId, ...(channelId ? { channelId } : {}) },
          ...(channelId ? {} : { ownerRequestId: messageId }),
        } as never,
      },
    },
  )
  const run = createAgentRun(userId, sessionId, live, undefined, {
    channelIds: channelId ? [channelId] : [],
  })

  agentRuns.set(run.key, run)
}

/** Writes a message, typed in the signed-in app unless told otherwise, and starts its answer. */
async function say(text: string, change: object = {}, sessionId = chat, signedIn = true) {
  serial += 1
  const messageId = `m${String(serial)}`

  await answering(messageId, sessionId === conversation ? { sessionId, channelId: '' } : {})
  await agentMessages().insertOne({
    sessionId,
    userId,
    messageId,
    ...(signedIn ? { signedInPostId: messageId } : {}),
    index: serial,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: userId, displayName: 'Dona' },
      source: 'nuphos',
      sentAt: new Date().toISOString(),
      ...change,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)

  return messageId
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Confluence on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  const clear = () => {
    agentRuns.clear()

    return Promise.all([
      officialMcpConnections().deleteMany({}),
      officialMcpPending().deleteMany({}),
      officialMcpClients().deleteMany({}),
      agentConversations().deleteMany({ teamId }),
      agentMessages().deleteMany({ userId }),
      teams().deleteMany({ _id: new ObjectId(teamId) }),
      slackAgentThreads().deleteMany({ teamId: teamId as never }),
      discordAgentThreads().deleteMany({ sessionId: { $in: [chat, bot] } }),
      pluginMarkedBots().deleteMany({ _id: bot }),
      users().deleteMany({ _id: { $in: [userId, otherId].map((id) => new ObjectId(id)) } }),
    ])
  }

  afterAll(async () => {
    config.mexericaOfficialMcp = settings
    config.agent.publicBackendUrl = publicUrl
    await clear()
    await closeDb()
  })

  beforeEach(async () => {
    await clear()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Team',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      members: [userId, otherId].map((id) => ({
        userId: new ObjectId(id),
        role: 'MEMBER',
        joinedAt: new Date(0),
      })),
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await users().insertMany(
      [userId, otherId].map((id) => ({
        _id: new ObjectId(id),
        name: 'Pessoa',
        email: `${id}@example.test`,
        createdAt: new Date(),
        updatedAt: new Date(),
      })) as never,
    )
    await agentConversations().insertMany([
      {
        sessionId: conversation,
        userId,
        teamId,
        generalAccess: 'none',
        metadata: { source: 'app' },
        createdAt: new Date(),
      },
      {
        sessionId: bot,
        userId,
        teamId,
        avatar: 'bot',
        generalAccess: 'none',
        createdAt: new Date(),
      },
      {
        sessionId: chat,
        userId,
        teamId,
        kind: 'channel',
        agentSessionIds: [bot],
        generalAccess: 'none',
        createdAt: new Date(),
      },
    ] as never)
    config.mexericaOfficialMcp = {
      ...settings,
      enabled: true,
      providers: ['confluence'],
      encryptionKey: '11'.repeat(32),
      encryptionKeyId: 'test',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    fake = atlassian()
  })

  test('stays out of the list until the server names it, and then only to disconnect', async () => {
    const listed = async () =>
      (await listForPerson({ teamId, userId })).find(({ id }) => id === 'confluence')

    config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, providers: [] }
    expect(await listed()).toBeUndefined()
    config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, providers: ['confluence'] }
    expect(await listed()).toMatchObject({ available: true, connections: [] })
    const account = await connect()

    config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, providers: ['conty'] }
    expect(await listed()).toMatchObject({ available: false, connections: [{ id: account.id }] })
    await say(LINK)
    expect((await send(account.id, open({ content_url: LINK }))).status).toBe(404)
    expect(await disconnectAccount({ ...person, connection: account.id }, deps())).toEqual({
      revoked: true,
    })
    expect(await listed()).toBeUndefined()
  })

  test('a consent that was refused or gives more than reading leaves no account', async () => {
    const started = await startSignIn({ ...person, initiator }, deps())
    const { state } = fake.approve(started.authorizeUrl)

    expect(
      await finishCallback(provider.id, { state, error: 'access_denied' }, deps()),
    ).toHaveProperty('error')
    fake.oauth.grantScope = 'read:confluence:agent-interface write:confluence:agent-interface'
    await expect(connect()).rejects.toThrow()
    expect(await officialMcpConnections().countDocuments({})).toBe(0)
  })

  test('describes one tool here, without asking Atlassian', async () => {
    const { id } = await connect()
    const opened = await send(id, rpc('initialize', { protocolVersion: '2025-06-18' }))
    const listed = (await (await send(id, rpc('tools/list'))).json()) as {
      result: { tools: { name: string }[] }
    }

    expect(await opened.json()).toMatchObject({ result: { protocolVersion: '2025-06-18' } })
    expect(listed.result.tools.map(({ name }) => name)).toEqual(['getConfluenceContent'])
    expect(fake.state.sent).toEqual([])
  })

  test('opens the page whose link the person sent, asking only for that page', async () => {
    const { id } = await connect()

    await say(`Resuma (${LINK}), por favor.`)
    const { text, isError } = await read(id)

    expect(isError).toBe(false)
    expect(text).toContain('# Plano')
    expect(text).toContain('&lt;b>fictício')
    expect(text).toContain('ac:image')
    expect(text).not.toContain('Pessoa Fictícia')
    expect(text).not.toContain('v:3')
    expect(fake.state.sent.map(({ method }) => method)).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/call',
    ])
    expect(calls()[0]).toMatchObject({
      session: 's1',
      params: {
        name: 'getConfluenceContent',
        arguments: {
          cloudId: 'https://acme.atlassian.net',
          contentId: '123456',
          detail: 'full',
          content_format: 'markdown',
        },
      },
    })
  })

  test('a link the person did not send themselves opens nothing', async () => {
    const { id } = await connect()
    const sender = { type: 'user', id: userId, displayName: 'Dona' }

    await say(LINK, { sender: { type: 'user', id: otherId, displayName: 'Convidada' } })
    await say(LINK, { sender: { type: 'agent', id: bot, displayName: 'Bot' } })
    await say(LINK, { sender: { ...sender, onBehalfOf: { id: otherId, displayName: 'Outra' } } })
    await say(LINK, { cliTokenId: 'chave' })
    await say(LINK, { requestId: 'cartao' })
    await say(LINK, {}, bot)
    await say('A página 123456 do espaço DOCS')
    await say('https://acme.atlassian.net/wiki/spaces/RH/pages/123456/Plano')
    await say('https://outra.atlassian.net/wiki/spaces/DOCS/pages/123456/Plano')
    expect(await read(id)).toMatchObject({ isError: true })
    expect(fake.state.sent).toEqual([])
    await say(LINK, { replyTo: { authorName: 'Bot', text: 'Mande o link' } })
    expect(await read(id)).toMatchObject({ isError: false })
  })

  test('a link sent through an outside client opens nothing, though it carries the owner as sender', async () => {
    const { id } = await connect()

    await say(LINK)
    await agentConversations().updateOne(
      { sessionId: bot },
      { $unset: { claudeCodePreviewContext: '' } },
    )
    expect(await read(id)).toMatchObject({ isError: true })
    const older = await say(LINK)

    await answering('another-message')
    expect(await read(id)).toMatchObject({ isError: true })
    await answering(older, { live: 'another-turn' })
    expect(await read(id)).toMatchObject({ isError: true })
    agentRuns.clear()
    expect(await read(id)).toMatchObject({ isError: true })
    expect(fake.state.sent).toEqual([])
    await answering(older)
    expect(await read(id)).toMatchObject({ isError: false })
  })

  test('a task opens nothing, not even for a link typed in the signed-in app', async () => {
    const { id } = await connect()
    const messageId = await say(LINK, {}, conversation)
    const turn = (signedIn: boolean) =>
      persistPreviewTurnContext(
        {
          sessionId: conversation,
          teamId,
          userId,
          actorUserId: userId,
          humanTurn: true,
          origin: 'user',
          signedIn,
          messages: [
            {
              role: 'user',
              id: messageId,
              metadata: {
                version: 1,
                sender: { type: 'user', id: userId, displayName: 'Dona' },
                source: 'nuphos',
                sentAt: new Date().toISOString(),
              },
              parts: [{ type: 'text', text: LINK }],
            },
          ],
          run: { streamId: messageId },
        } as unknown as PreviewChatTurnArgs,
        messageId,
      )

    await agentConversations().updateOne(
      { sessionId: conversation },
      { $unset: { claudeCodePreviewContext: '' } },
    )
    await turn(false)
    expect(await read(id, LINK, conversation)).toMatchObject({ isError: true })
    expect(fake.state.sent).toEqual([])
    await turn(true)
    expect(await read(id, LINK, conversation)).toMatchObject({ isError: true })
    expect(fake.state.sent).toEqual([])
  })

  test('in the 1:1 chat with the Bot, a signed-in post opens its page, now or in the next question', async () => {
    const { id } = await connect()
    const outside = await say(LINK, {}, chat, false)

    expect(await read(id)).toMatchObject({ isError: true })
    const other = await say('Resuma a página')

    expect(await read(id)).toMatchObject({ isError: true })
    await say(LINK)
    expect(await read(id)).toMatchObject({ isError: false })
    await say('E os prazos?')
    expect(await read(id)).toMatchObject({ isError: false })
    await answering(outside)
    expect(await read(id)).toMatchObject({ isError: true })
    await answering(other, { channelId: conversation })
    expect(await read(id)).toMatchObject({ isError: true })
  })

  test('nothing opens while anyone else reads the chat or the Bot, or once did in the chat', async () => {
    const { id } = await connect()

    await say(LINK)
    const refused = async () => {
      expect(await read(id)).toMatchObject({ isError: true })
      expect(fake.state.sent).toEqual([])
      expect((await markedBots([bot])).size).toBe(0)
    }

    for (const fields of [
      { externalBotPrivateRoom: true },
      { externalBotDirectLink: 'link' },
      { webhookId: 'hook' },
      { guestAgentIds: [bot] },
      { participantIds: [otherId] },
      { group: true },
      { memberReadSeq: { [otherId]: 1 } },
      { timelineEvents: [{ kind: 'participant_removed', at: new Date(), targetId: otherId }] },
    ]) {
      const undo = Object.fromEntries(Object.keys(fields).map((key) => [key, '']))

      await agentConversations().updateOne({ sessionId: chat }, { $set: fields as never })
      await refused()
      await agentConversations().updateOne({ sessionId: chat }, { $unset: undo as never })
    }
    for (const generalAccess of ['view', 'reply'] as const) {
      await agentConversations().updateOne({ sessionId: chat }, { $set: { generalAccess } })
      await refused()
    }
    await agentConversations().updateOne({ sessionId: chat }, { $set: { generalAccess: 'none' } })
    for (const threads of [slackAgentThreads, discordAgentThreads])
      for (const sessionId of [chat, bot]) {
        await threads().insertOne({ sessionId, teamId, origin: 'user_pickup' } as never)
        await refused()
        await threads().deleteOne({ sessionId })
      }
    await agentConversations().insertOne({
      sessionId: group,
      userId,
      teamId,
      kind: 'channel',
      group: true,
      agentSessionIds: [bot],
      participantIds: [otherId],
      generalAccess: 'none',
      createdAt: new Date(),
    } as never)
    await refused()
    await agentConversations().deleteOne({ sessionId: group })
    expect(await read(id)).toMatchObject({ isError: false })
  })

  test('a Bot whose own access is not private opens nothing', async () => {
    const { id } = await connect()
    const change = (update: object) =>
      agentConversations().updateOne({ sessionId: bot }, update as never)

    await say(LINK)
    for (const update of [
      { $set: { participantIds: [otherId] } },
      { $set: { generalAccess: 'view' } },
      // Before access was recorded, the whole team could read.
      { $unset: { generalAccess: '' } },
    ]) {
      await change(update)
      expect(await read(id)).toMatchObject({ isError: true })
      expect(fake.state.sent).toEqual([])
      expect((await markedBots([bot])).size).toBe(0)
      await change({ $set: { generalAccess: 'none' }, $unset: { participantIds: '' } })
    }
    await change({ $set: { participantIds: [userId] } })
    expect(await read(id)).toMatchObject({ isError: false })
  })

  test('an account saved with more or less than reading opens nothing', async () => {
    const { id } = await connect()
    const reading = 'read:confluence:agent-interface'

    await say(LINK)
    for (const scopes of [
      [],
      ['offline_access'],
      [reading, 'write:confluence:agent-interface'],
      [reading, 'read:jira:agent-interface'],
      ['read:board:trello', 'offline_access'],
    ]) {
      await officialMcpConnections().updateOne({}, { $set: { scopes } })
      expect(await read(id)).toMatchObject({ isError: true })
      expect(fake.state.sent).toEqual([])
      expect((await markedBots([bot])).size).toBe(0)
    }
    await officialMcpConnections().updateOne({}, { $set: { scopes: [reading] } })
    expect(await read(id)).toMatchObject({ isError: false })
  })

  test('someone let in while Atlassian answers keeps the page from being handed over', async () => {
    const { id } = await connect()

    await say(LINK)
    for (const fields of [{ participantIds: [otherId] }, { generalAccess: 'view' }]) {
      const before = calls().length

      // Written straight to the database, as if it had passed the server's guard just before.
      fake.state.calls.push(async () => {
        await agentConversations().updateOne({ sessionId: chat }, { $set: fields as never })

        return fake.event(2, fake.text(JSON.stringify(fake.state.page)))
      })
      const { text, isError } = await read(id)

      expect(calls()).toHaveLength(before + 1)
      expect(isError).toBe(true)
      expect(text).not.toContain('Plano')
      await agentConversations().updateOne(
        { sessionId: chat },
        { $set: { generalAccess: 'none' }, $unset: { participantIds: '' } },
      )
    }
    expect(await read(id)).toMatchObject({ isError: false })
  })

  test('from the reading on, the server lets nobody else into what the Bot says', async () => {
    const { id } = await connect()

    await agentConversations().insertOne({
      sessionId: group,
      userId,
      teamId,
      kind: 'channel',
      group: true,
      agentSessionIds: [],
      participantIds: [otherId],
      generalAccess: 'none',
      createdAt: new Date(),
    } as never)
    await say(LINK)
    expect(await read(id)).toMatchObject({ isError: false })
    const privateBot = { code: expect.stringMatching(/^plugin_private_(bot|history)$/u) }

    await expect(
      inviteConversationParticipants(chat, { id: userId, name: 'Dona' }, [otherId]),
    ).rejects.toMatchObject(privateBot)
    await expect(setGeneralAccess(chat, 'view')).rejects.toMatchObject(privateBot)
    await expect(addChannelAgent(group, bot, userId)).rejects.toMatchObject(privateBot)
    expect(await agentConversations().findOne({ sessionId: chat })).toMatchObject({
      generalAccess: 'none',
      agentSessionIds: [bot],
    })
    expect(await read(id)).toMatchObject({ isError: false })
  })

  test('extra arguments, other tools and batches never reach Atlassian', async () => {
    const { id } = await connect()

    await say(LINK)
    for (const args of [
      { content_url: LINK, detail: 'ai_summary' },
      { content_url: LINK, draft: true },
      { content_url: LINK, cloudId: 'https://outra.atlassian.net' },
      { content_id: '123456' },
    ])
      expect(await (await send(id, open(args))).json()).toMatchObject({ error: { code: -32602 } })
    for (const name of [
      'searchConfluence',
      'updateConfluenceContent',
      'executeRead',
      'getJiraIssue',
    ])
      expect(
        await (await send(id, rpc('tools/call', { name, arguments: {} }))).json(),
      ).toMatchObject({
        error: { code: -32001 },
      })
    expect(await (await send(id, [open({ content_url: LINK })])).json()).toHaveProperty('error')
    expect(await read(id, 'https://acme.atlassian.net/wiki/x/4_sXAQ')).toMatchObject({
      isError: true,
    })
    expect(fake.state.sent).toEqual([])
  })

  test('an answer from another page, space or site, or that cannot be confirmed, is dropped', async () => {
    const { id } = await connect()

    await say(LINK)
    for (const change of [
      { id: '999' },
      { externalUrl: LINK.replace('DOCS', 'RH') },
      { externalUrl: LINK.replace('acme', 'outra') },
      { externalUrl: 'https://acme.atlassian.net/wiki/x/4_sXAQ' },
      { id: undefined },
      { body: undefined },
    ]) {
      fake.state.page = pageAnswer({ title: 'Salários', ...change })
      const answer = await read(id)

      expect(answer.isError).toBe(true)
      expect(answer.text).not.toContain('Salários')
    }
  })

  test('an answer that names no address is the page of the number asked, wrapped or not', async () => {
    const { id } = await connect()
    const { data } = pageAnswer()

    await say(LINK)
    for (const page of [{ data }, data, { data: { ...data, externalUrl: LINK } }]) {
      fake.state.page = page
      const answer = await read(id)

      expect(answer.isError).toBe(false)
      expect(answer.text).toContain('# Plano')
      expect(answer.text).toContain('https://acme.atlassian.net/wiki/spaces/DOCS/pages/123456')
    }
  })

  test('only a page is handed over, a live doc by any of its names included', async () => {
    const { id } = await connect()

    await say(LINK)
    for (const type of ['page', 'live', 'live_doc', 'LiveDoc']) {
      fake.state.page = pageAnswer({ type })
      expect([type, (await read(id)).isError]).toEqual([type, false])
    }
    for (const type of ['blogpost', 'comment', 'database', 'whiteboard', 'folder', undefined]) {
      fake.state.page = pageAnswer({ type, title: 'Salários' })
      const answer = await read(id)

      expect([type, answer.isError]).toEqual([type, true])
      expect(answer.text).not.toContain('Salários')
    }
  })

  test('a live doc is read again as HTML, and a long page says it was cut', async () => {
    const { id } = await connect()

    await say(LINK)
    fake.state.calls.push(() =>
      fake.event(
        2,
        fake.text(
          '400: Markdown reads are not supported for Live Docs; request content_format=html',
          true,
        ),
      ),
    )
    fake.state.page = pageAnswer({ body: { value: 'x'.repeat(130_000) } })
    const { text } = await read(id)

    expect(
      calls().map(({ params }) => (params!.arguments as { content_format: string }).content_format),
    ).toEqual(['markdown', 'html'])
    expect(text).toContain('"truncated":true')
    expect(text.length).toBeLessThan(125_000)
  })

  test("Atlassian's refusals and waits are told in our words", async () => {
    const { id } = await connect()

    await say(LINK)
    fake.state.calls.push(() => fake.event(2, fake.text('SECRET internal detail', true)))
    const refused = await read(id)

    expect(refused.isError).toBe(true)
    expect(refused.text).not.toContain('SECRET')
    fake.state.status = 429
    expect((await read(id)).text).toContain('22 seconds')
    fake.state.status = 403
    expect((await read(id)).isError).toBe(true)
    fake.state.status = 500
    expect((await read(id)).isError).toBe(true)
    expect((await officialMcpConnections().findOne({}))?.status).toBe('active')
  })

  test('access ended at Atlassian asks to sign in again', async () => {
    const { id } = await connect()

    await say(LINK)
    fake.state.status = 401
    expect((await read(id)).text).toContain('Sign in again')
    expect((await officialMcpConnections().findOne({}))?.status).toBe('reconnect')
    expect((await send(id, open({ content_url: LINK }))).status).toBe(403)
  })

  test('each account opens only for its owner and allowed Bots, and stops on disconnect', async () => {
    const first = await signIn()
    const second = await signIn({ kind: 'add' })
    const ask = open({ content_url: LINK })

    await say(LINK)
    expect((await send(first.id, ask, bot)).status).toBe(403)
    await setAccountBot({ ...person, connection: first.id, botId: bot, allowed: true })
    expect(await read(first.id, LINK, bot)).toMatchObject({ isError: false })
    expect((await send(second.id, ask, bot)).status).toBe(403)
    expect((await send(first.id, ask, conversation, otherId)).status).toBe(403)
    expect(
      (await listForPerson({ teamId, userId: otherId })).find(({ id }) => id === 'confluence')
        ?.connections,
    ).toEqual([])
    await setAccountBot({ ...person, connection: first.id, botId: bot, allowed: false })
    expect((await send(first.id, ask, bot)).status).toBe(403)
    expect(await disconnectAccount({ ...person, connection: first.id }, deps())).toEqual({
      revoked: true,
    })
    expect(fake.oauth.revoked).toHaveLength(2)
    expect((await send(first.id, ask)).status).toBe(403)
    await setAccountBot({ ...person, connection: second.id, botId: bot, allowed: true })
    expect(await read(second.id)).toMatchObject({ isError: false })
  })
})
