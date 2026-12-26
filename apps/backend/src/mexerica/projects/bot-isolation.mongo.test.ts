// What a project's Bot reaches, met with the whole app, the credentials the server really gives an agent
// and what is stored (MEP-1974). Fictitious data in an isolated database.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { createBot } from '@/lib/agent/bots'
import { agentConversations, agentMessages, upsertConversationShell } from '@/lib/agent/db'
import { agentMemories } from '@/lib/agent/memory-native/store/shared'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { createSessionTools } from '@/lib/agent/tools-sessions'
import { closeDb, connectDb, db } from '@/lib/db'
import { signNuphosToken } from '@/lib/identity/auth'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { isHiddenSession, runWithHiddenSessions } from '@/lib/identity/token-team-scope'
import { JOURNAL_COLLECTION } from '@/lib/journal'
import { nuphosAsk } from '@/routes/mcp/ask'

import { messageSearchIndex, setupMessageSearchIndexes } from '../search/store'

import { openProjectBot, releaseProjectBot } from './bot'
import { projectWorkOf } from './bot-marker'
import { projectLine } from './bot-wall'
import { createProject } from './service'
import { mongoProjectStore, projects } from './store'

import type { ProjectActor, ProjectDeps } from './service'
import type { McpCallContext } from '@/routes/mcp/types'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const id = () => new ObjectId().toHexString()
const uuid = () => crypto.randomUUID()
const ana = id()
const team = id()
const now = new Date()
const WORD = 'jabuticaba'

const actor: ProjectActor = { teamId: team, userId: ana, role: 'EDITOR' }
const live: ProjectDeps = {
  store: mongoProjectStore,
  memberIds: async () => [ana],
  now: () => new Date(),
}
// The real maker of Bots, on a computer chosen here instead of one read from the runtime catalog.
const make: typeof createBot = (userId, teamId, bypass, bot, sessionId) =>
  createBot(userId, teamId, bypass, { ...bot, agentRuntime: 'claude-code' }, sessionId)

async function projectWithBot(name: string) {
  const project = await createProject(live, actor, {
    name,
    repos: [],
    instructions: '',
    visibility: 'private',
    memberIds: [],
  })
  const { sessionId } = await openProjectBot(live, actor, project._id, 'pt-BR', { create: make })

  return { projectId: project._id, bot: sessionId, work: await workOf(sessionId) }
}

async function workOf(parent: string) {
  const source = await agentConversations().findOne({ sessionId: parent })
  const sessionId = uuid()

  await upsertConversationShell({
    sessionId,
    userId: ana,
    teamId: team,
    title: 'Trabalho',
    firstMessage: 'faça',
    source: 'agent.thread',
    agentRuntime: 'claude-code',
    parentSessionId: parent,
    parentGrants: source!,
    ...projectWorkOf(source!),
  })

  return sessionId
}

async function plain(over: Record<string, unknown> = {}) {
  const sessionId = uuid()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId: team,
    title: 'Conversa',
    firstMessage: '',
    messageCount: 1,
    createdAt: now,
    lastActiveAt: now,
    generalAccess: 'none',
    ...over,
  } as never)

  return sessionId
}

/** One message said, found by the search, in the audit trail and counted in the usage. */
async function say(sessionId: string) {
  const messageId = uuid()

  await agentMessages().insertOne({
    sessionId,
    userId: ana,
    messageId,
    index: 0,
    role: 'user',
    parts: [{ type: 'text', text: WORD }],
    createdAt: now,
  } as never)
  await messageSearchIndex().insertOne({
    _id: `${sessionId}:${messageId}`,
    teamId: team,
    sessionId,
    ownerUserId: ana,
    messageId,
    messageIndex: 0,
    role: 'user',
    messageText: WORD,
    attachmentNames: '',
    attachmentText: '',
    attachments: [],
    messageCreatedAt: now,
    indexedAt: now,
    indexVersion: 1,
  })
  await db()
    .collection(JOURNAL_COLLECTION)
    .insertOne({
      sessionId,
      v: 1,
      eventId: uuid(),
      seq: 1,
      ts: now.toISOString(),
      type: 'user_message',
      actor: { userId: ana, teamId: team },
      session: {
        conversationId: sessionId,
        requestId: null,
        streamId: null,
        toolCallId: null,
        modelId: null,
      },
      payload: { text: WORD },
      payloadHash: '',
      prevHash: '',
      entryHash: '',
    })
  await agentTokenUsage().insertOne({
    recordId: uuid(),
    sessionId,
    userId: ana,
    teamId: team,
    operation: 'agent.turn',
    source: 'agent-runtime',
    accounting: 'upstream_reported',
    provider: 'claude-code',
    modelId: 'model',
    kind: 'step_total',
    tokens: { totalTokens: 100 },
    createdAt: new Date(),
  } as never)
}

const { app } = await import('@/index-app')

/** The token a run of this conversation is started with. */
const runOf = (sessionId: string) => signNuphosToken(ana, 600, sessionId)

async function call(bearer: string, path: string, method = 'GET', body?: unknown) {
  const response = await app.request(path, {
    method,
    headers: {
      authorization: `Bearer ${bearer}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

  return { status: response.status, text: await response.text() }
}

describe.skipIf(!mongoEnabled)('a project’s Bot reaches its project alone (MEP-1974)', () => {
  let person = ''
  let own: Awaited<ReturnType<typeof projectWithBot>>
  let other: Awaited<ReturnType<typeof projectWithBot>>
  let loose = ''
  let ordinary = ''
  const names = () => ({ own, other, loose, ordinary })
  /** Which of the conversations a text tells of. */
  const told = (text: string) =>
    Object.entries({
      bot: own.bot,
      work: own.work,
      otherBot: other.bot,
      otherWork: other.work,
      loose,
      ordinary,
    }).flatMap(([name, sessionId]) => (text.includes(sessionId) ? [name] : []))

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await agentConversations().createIndex({ sessionId: 1 }, { unique: true })
    await setupMessageSearchIndexes()
    await users().insertOne({
      _id: new ObjectId(ana),
      name: 'Ana',
      username: ana,
      email: `${ana}@example.invalid`,
      language: 'en',
      avatarURL: '',
      createdAt: now,
      updatedAt: now,
    })
    await teams().insertOne({
      _id: new ObjectId(team),
      name: 'Equipe de teste',
      avatarUrl: '',
      ownerID: new ObjectId(ana),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [{ userId: new ObjectId(ana), role: 'ADMINISTRATOR', joinedAt: now }],
    })
    own = await projectWithBot('Loja Aurora')
    other = await projectWithBot('Bosque')
    loose = await plain()
    ordinary = await plain({ avatar: '05-rembrandt' })
    for (const one of [own.bot, own.work, other.bot, other.work, loose, ordinary]) await say(one)
    person = await createUserSession(ana)
  }, 60_000)

  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await agentMessages().deleteMany({ userId: ana })
    await messageSearchIndex().deleteMany({ teamId: team })
    await agentTokenUsage().deleteMany({ teamId: team } as never)
    await agentMemories().deleteMany({ teamId: team })
    await db().collection(JOURNAL_COLLECTION).deleteMany({ 'actor.teamId': team })
    await userSessions().deleteMany({ userId: ana })
    await users().deleteOne({ _id: new ObjectId(ana) })
    await teams().deleteOne({ _id: new ObjectId(team) })
    await closeDb()
  })

  test('the search, the audit trail, the lists and the usage tell it of its own project only', async () => {
    const day = 86_400_000
    const range = `from=${new Date(Date.now() - day).toISOString()}&to=${new Date(Date.now() + day).toISOString()}`

    for (const path of [
      `/mexerica-search/messages?teamId=${team}&q=${WORD}`,
      `/agent-journal?teamId=${team}`,
      `/agent-journal?teamId=${team}&view=events`,
      `/agent-journal?teamId=${team}&scope=team&view=events`,
      `/agent-journal/export?teamId=${team}&scope=mine`,
      `/agent-journal/export?teamId=${team}&scope=team`,
      `/teams/${team}/usage/query?${range}&groupBy=conversation`,
    ]) {
      for (const observer of [own.bot, own.work]) {
        const { status, text } = await call(runOf(observer), path)

        expect([path, status, told(text)]).toEqual([path, 200, ['bot', 'work']])
      }
      expect([path, told((await call(person, path)).text)]).toEqual([
        path,
        ['bot', 'work', 'otherBot', 'otherWork', 'loose', 'ordinary'],
      ])
      // An ordinary Bot keeps what it had: everything of its person's but the projects' Bots.
      const seen = told((await call(runOf(ordinary), path)).text)

      expect([path, seen.includes('loose'), seen.includes('ordinary')]).toEqual([path, true, true])
      expect([path, seen.includes('bot'), seen.includes('otherBot')]).toEqual([path, false, false])
    }
    const { text } = await call(runOf(own.bot), `/agent/conversations?teamId=${team}&limit=100`)

    expect(told(text).filter((name) => name !== 'bot' && name !== 'work')).toEqual([])
  })

  test('a conversation outside it is not found, by its address or in a request', async () => {
    for (const observer of [own.bot, own.work]) {
      for (const outside of [other.bot, other.work, loose, ordinary]) {
        expect(
          (await call(runOf(observer), `/agent/conversations/${outside}?teamId=${team}`)).status,
        ).toBe(404)
        expect((await call(runOf(observer), `/agent-journal/${outside}`)).status).toBe(404)
      }
      expect((await call(runOf(observer), `/agent-journal/${own.work}`)).status).toBe(200)
    }
    expect((await call(person, `/agent-journal/${loose}`)).status).toBe(200)
  })

  test('a favorite that opens another conversation is not shown to it, nor lost when it saves', async () => {
    const at = `/teams/${team}/favorites`
    const entries = [own.work, loose].map((one) => ({ label: 'Chat', key: `c:${one}` }))

    expect((await call(person, at, 'PUT', { expectedRevision: 0, entries })).status).toBe(200)
    expect(told((await call(runOf(own.bot), at)).text)).toEqual(['work'])
    await call(runOf(own.bot), at, 'PUT', { expectedRevision: 1, entries: entries.slice(0, 1) })
    expect(told((await call(person, at)).text)).toEqual(['work', 'loose'])
  })

  test('the memories it lists are the team’s, never the person’s own', async () => {
    const memory = (text: string, over: Record<string, unknown>) =>
      agentMemories().insertOne({
        _id: new ObjectId(),
        ownerUserId: ana,
        teamId: team,
        type: 'fact',
        title: text,
        text,
        categories: [],
        createdAt: now,
        updatedAt: now,
        ...over,
      } as never)

    await memory('pessoal-solta', { scope: 'personal' })
    await memory('pessoal-do-trabalho', { scope: 'personal', conversationId: own.work })
    await memory('da-equipe', { scope: 'team', conversationId: ordinary })
    const path = `/agent/memories?teamId=${team}&scope=`
    const seen = (text: string) =>
      ['pessoal-solta', 'pessoal-do-trabalho', 'da-equipe'].filter((one) => text.includes(one))
    const lists = async (bearer: string) =>
      seen((await call(bearer, `${path}personal`)).text + (await call(bearer, `${path}team`)).text)

    for (const observer of [own.bot, own.work])
      expect(await lists(runOf(observer))).toEqual(['da-equipe'])
    expect(await lists(person)).toHaveLength(3)
    expect(await lists(runOf(ordinary))).toEqual(
      expect.arrayContaining(['pessoal-solta', 'da-equipe']),
    )
  })

  test('work opened during a request is within its reach at once', async () => {
    const line = (await projectLine(own.bot))!

    await runWithHiddenSessions(
      new Set(),
      async () => {
        const opened = await workOf(own.bot)

        expect(isHiddenSession(opened)).toBe(false)
        expect(isHiddenSession(loose)).toBe(true)
      },
      line,
    )
    expect(await projectLine(ordinary)).toBeNull()
    expect(await projectLine('')).toBeNull()
  })

  test('neither it nor its work makes another Bot, or a conversation outside the project', async () => {
    const count = () => agentConversations().countDocuments({ teamId: team })
    const before = await count()

    for (const observer of [own.bot, own.work]) {
      const made = await createSessionTools(ana, observer, team).create_bot!.execute!(
        { name: 'Ajudante' } as never,
        {} as never,
      )

      expect(made).toEqual({ error: expect.stringContaining('create_thread') })
      for (const path of ['/agent/bots', '/agent/channels']) {
        const answer = await call(runOf(observer), path, 'POST', {
          teamId: team,
          title: 'Ajudante',
        })

        expect(answer.status).toBe(403)
        expect(JSON.parse(answer.text).error.code).toBe('project_bot_stays')
      }
      const asked = await nuphosAsk({ team_id: team, prompt: 'faça', wait: false }, {
        userId: ana,
        teamId: team,
        agentRun: true,
        observer,
      } as unknown as McpCallContext)

      expect(JSON.stringify(asked)).toContain('create_thread')
    }
    expect(await count()).toBe(before)
    for (const bearer of [person, runOf(ordinary)])
      expect(
        (await call(bearer, '/agent/channels', 'POST', { teamId: team, title: 'Equipe' })).status,
      ).toBe(201)
  })

  test('once its project is gone it reaches what was of the project, and nothing loose', async () => {
    const gone = await projectWithBot('Vai embora')

    await projects().deleteOne({ _id: gone.projectId })
    await releaseProjectBot(team, gone.projectId, ana)
    expect(await projectLine(gone.bot)).toEqual(new Set([gone.bot, gone.work]))
    // Work taken out of every project keeps to itself.
    await agentConversations().updateOne(
      { sessionId: gone.work },
      { $unset: { mexericaProjectId: '' } },
    )
    expect(await projectLine(gone.work)).toEqual(new Set([gone.work]))
    const { text } = await call(runOf(gone.work), `/agent/conversations?teamId=${team}&limit=100`)

    expect(told(text)).toEqual([])
    expect(names().loose).toBe(loose)
  })
})
