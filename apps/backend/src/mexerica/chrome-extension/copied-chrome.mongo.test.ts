// A copy of a conversation that read the person's Chrome keeps its mark, through the real routes and
// turns, against a real MongoDB and a runtime over a real WebSocket. Runs when TEST_MONGODB_URI is set.
import * as agentRoutes from '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages, liveAttachment } from '@/lib/agent/db/shared'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import * as runAdmission from '@/lib/agent/run-admission'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { configureTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'

import { markChromeRead } from './model-lock'
import { FREE, PAID, startRuntime } from './model-lock.fixture'

const { endpoint, state, prompted, stop } = startRuntime()
const owner = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const bot = `bot-${teamId}`
const chat = `chat-${teamId}`
const fork = `fork-${teamId}`
const now = new Date()
let token = ''

useConversationChatRoute({
  resolveConversationChatRuntime: async () => ({ runtime: 'opencode', endpoint }) as never,
})

const app = new Hono().route('/agent', agentRoutes.agent).onError(errorHandler)
const send = (method: string, path: string, body: object) =>
  app.request(`/agent${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-atlas-client': 'nuphos-desktop/0.185.0',
      'x-atlas-locale': 'pt-BR',
      'accept-language': 'pt-BR',
    },
    body: JSON.stringify(body),
  })

async function until(done: () => unknown) {
  const end = Date.now() + 20_000

  while (!(await done())) {
    if (Date.now() > end) throw new Error('Timed out')
    await Bun.sleep(20)
  }
}
const idle = () =>
  until(() => [bot, chat, fork].every((id) => !runAdmission.localSessionHasWork(owner, id)))
const ask = async (text: string, id = bot) => {
  const response = await send('POST', '/chat', {
    id,
    teamId,
    streamId: randomUUID(),
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
  })
  const frames = (await response.text())
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>)

  await idle()

  return frames
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Chrome content that goes on in another way', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
    configureTurnRunner(agentRoutes as never)
    installQueuedTurnStarter(startQueuedTurn)
    await users().insertOne({
      _id: new ObjectId(owner),
      name: 'Ana',
      username: owner,
      email: `${owner}@example.invalid`,
      language: 'pt-BR',
      avatarURL: '',
      createdAt: now,
      updatedAt: now,
    })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [{ userId: new ObjectId(owner), role: 'EDITOR', joinedAt: now }],
    })
    token = await createUserSession(owner)
  })
  beforeEach(async () => {
    await idle()
    state.model = FREE
    state.working = undefined
    prompted.length = 0
    await agentMessages().deleteMany({ sessionId: { $in: [bot, chat, fork] } })
    await agentConversations().deleteMany({ teamId })
    const base = {
      teamId,
      userId: owner,
      firstMessage: 'hi',
      messageCount: 0,
      generalAccess: 'none',
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      { ...base, sessionId: bot, title: 'Lima', avatar: 'bot', agentRuntime: 'opencode' },
      { ...base, sessionId: chat, title: '', kind: 'channel', agentSessionIds: [bot] },
    ] as never[])
    await markChromeRead(bot)
  })
  afterAll(async () => {
    await idle()
    installQueuedTurnStarter(null)
    await agentMessages().deleteMany({ sessionId: { $in: [bot, chat, fork] } })
    await agentConversations().deleteMany({ teamId })
    await userSessions().deleteMany({ userId: owner })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteOne({ _id: new ObjectId(owner) })
    await stop()
    await closeDb()
  })

  const PAGE_TEXT = 'SALDO DA PAGINA 4.812'
  const said = (id: string, index: number) => ({
    id,
    role: index % 2 ? 'assistant' : 'user',
    parts: [{ type: 'text', text: index % 2 ? PAGE_TEXT : 'Leia a página' }],
  })
  const store = (sessionId: string, ids: string[]) =>
    agentMessages().insertMany(
      ids.map((id, index) => ({
        sessionId,
        userId: owner,
        teamId,
        messageId: id,
        index,
        role: index % 2 ? 'assistant' : 'user',
        parts: said(id, index).parts,
        createdAt: now,
        updatedAt: now,
      })) as never[],
    )
  /** What the Desktop sends for a fork, an edited message or a session of the computer. */
  const copy = (ids: string[], baseIndex?: number) =>
    send('PUT', `/conversations/${fork}/transcript`, {
      teamId,
      title: 'Lima',
      agentRuntime: 'opencode',
      import: true,
      ...(baseIndex ? { baseIndex } : {}),
      messages: ids.map((id, index) => said(id, index + (baseIndex ?? 0))),
    })
  const markOf = async (sessionId: string) =>
    Boolean((await agentConversations().findOne({ sessionId }))?.mexericaChromeReadAt)

  test('a copy of the conversation, whole or up to an edited message, is refused too', async () => {
    const ids = ['a', 'b', 'c', 'd'].map((id) => `${id}-${teamId}`)

    await store(bot, ids)
    expect((await copy(ids.slice(0, 2))).status).toBe(200)
    expect(await markOf(fork)).toBe(true)
    await ask('Quanto era?', fork)
    expect(prompted).toEqual([])

    state.model = PAID
    await ask('Quanto era?', fork)
    expect(prompted.join('')).toContain(PAGE_TEXT)
  })

  test('a history sent in parts takes the mark with the part that has the message', async () => {
    const own = [`e-${teamId}`, `f-${teamId}`]

    await store(bot, ['imported-0', 'imported-1', ...own])
    expect((await copy(['imported-0', 'imported-1'])).status).toBe(200)
    expect(await markOf(fork)).toBe(false)
    expect((await copy(own, 2)).status).toBe(200)
    expect(await markOf(fork)).toBe(true)
  })

  test('a copy of a conversation without it, and a session of the computer, stay as they were', async () => {
    await store(bot, ['imported-0', 'imported-1'])
    await copy(['imported-0', 'imported-1', `g-${teamId}`, `h-${teamId}`])
    expect(await markOf(fork)).toBe(false)
    await ask('E agora?', fork)
    expect(prompted.join('')).toContain('E agora?')
  })

  test('a page the person attached in the panel counts as read', async () => {
    await agentConversations().updateOne(
      { sessionId: bot },
      { $unset: { mexericaChromeReadAt: '' } },
    )
    state.model = PAID
    await ask(
      `<untrusted_browser_page>\nURL: https://banco.example/\nTitle: Conta\nPage text:\n${PAGE_TEXT}\n</untrusted_browser_page>\n\nResuma`,
    )
    expect(prompted.join('')).toContain(PAGE_TEXT)
    expect(await markOf(bot)).toBe(true)
    prompted.length = 0
    state.model = FREE
    await ask('E agora?')
    expect(prompted).toEqual([])
  })

  /** A reply that keeps going, and a message from the panel that waits behind it. */
  const queueBehind = async (model: string, text: string) => {
    const reply = Promise.withResolvers<void>()
    const id = randomUUID()

    await agentConversations().updateOne(
      { sessionId: bot },
      { $unset: { mexericaChromeReadAt: '' }, $set: { initialSessionConfig: { model } } },
    )
    state.model = model
    state.working = reply.promise
    const first = ask('Trabalho longo')

    await until(() => prompted.length === 1)
    await until(async () => {
      const now = await agentConversations().findOne({ sessionId: bot })

      return now && liveAttachment(now)
    })
    const waiting = await send('POST', '/chat', {
      id: bot,
      teamId,
      streamId: randomUUID(),
      messages: [{ id, role: 'user', parts: [{ type: 'text', text }] }],
    })

    await waiting.text()

    return {
      intoReply: () =>
        send('POST', `/conversations/${bot}/steer?teamId=${teamId}`, { text, queuedId: id }),
      finish: async () => {
        state.working = undefined
        reply.resolve()
        await first
      },
    }
  }
  const PICTURE = `O que é?\n\n<untrusted_browser_page>\nFrom the person's Chrome: @img1\n</untrusted_browser_page>`

  test('a message sent from the queue into a reply marks the conversation', async () => {
    const { intoReply, finish } = await queueBehind(PAID, PICTURE)

    expect((await intoReply()).status).toBe(200)
    expect(prompted.at(-1)).toContain('O que é?')
    expect(await markOf(bot)).toBe(true)
    await finish()
    prompted.length = 0
    state.model = FREE
    await ask('E agora?')
    expect(prompted).toEqual([])
  })

  test('it does not join a reply on a refused model, nor go out in its own turn', async () => {
    const { intoReply, finish } = await queueBehind(FREE, PICTURE)

    expect((await intoReply()).status).toBe(409)
    await finish()
    await until(() => markOf(bot))
    await idle()
    expect(prompted.join('')).not.toContain('O que é?')
  })

  test('a message with nothing from Chrome joins as before', async () => {
    const { intoReply, finish } = await queueBehind(FREE, 'Só mais uma coisa')

    expect((await intoReply()).status).toBe(200)
    expect(prompted.at(-1)).toContain('Só mais uma coisa')
    expect(await markOf(bot)).toBe(false)
    await finish()
  })
})
