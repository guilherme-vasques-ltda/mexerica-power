import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { users } from '@/lib/identity/shared'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { CONTENT_RULE } from '../agent-prompt/content-rule'
import { BOT_INTERVIEW_TEAM_DATA } from '../team-data/bot-interview-data'

import { createBotInterviewRoutes } from './routes'
import { INTERVIEW_STALE_MS, interviews, MAX_INTERVIEWS } from './store'

import type { Asked, InterviewBot } from './ask'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/lib/identity/request-variables'

useIdentity({ getTeamMembership: (async () => ({ role: 'EDITOR' })) as never })

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const ana = new ObjectId()
const bia = new ObjectId()
const people = [ana, bia]
const team = new ObjectId().toHexString()
const RULES = 'Confirme antes de enviar.'
const sample = { title: 'Pedido atrasado', prompt: 'Cadê meu pedido?', watch: 'Pede o número' }

type Question = { system: string; text: string }
type Item = Record<string, unknown> & { id: string; status: string }

describe.skipIf(!hasMongo)('Bot interviews with real sessions and MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_bot_interview_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
    const now = new Date()

    await users().insertMany(
      people.map((_id) => ({
        _id,
        email: `${_id.toHexString()}@example.test`,
        name: 'Sample person',
        username: _id.toHexString(),
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
  })

  afterAll(async () => {
    await userSessions().deleteMany({ userId: { $in: people.map((id) => id.toHexString()) } })
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  async function makeBot(patch: Partial<AgentConversation> = {}) {
    const sessionId = crypto.randomUUID()
    const now = new Date()

    await agentConversations().insertOne({
      sessionId,
      userId: ana.toHexString(),
      teamId: team,
      title: 'Atendimento',
      avatar: 'base',
      isBot: true,
      instructions: RULES,
      generalAccess: 'none',
      createdAt: now,
      updatedAt: now,
      ...patch,
    } as unknown as AgentConversation)

    return sessionId
  }

  async function signIn(
    person: ObjectId,
    ask: (bot: InterviewBot, question: Question, signal: AbortSignal) => Promise<Asked> = () =>
      Promise.resolve({ answer: 'Qual é o número do pedido?' }),
  ) {
    const token = await createUserSession(person.toHexString())
    const asked: Question[] = []
    const app = new Hono<{ Variables: AuthVariables }>()

    app.onError(errorHandler)
    app.use('*', requireAuth)
    app.route(
      '/',
      createBotInterviewRoutes({
        teamOf: () => Promise.resolve(team),
        ask: (bot, question, signal) => {
          asked.push(question)

          return ask(bot, question, signal)
        },
      }),
    )
    const call = async (method: string, bot: string, path = '', body?: unknown) => {
      const response = await app.request(`/conversations/${bot}/interviews${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })

      return {
        status: response.status,
        json: (await response.json()) as {
          item: Item
          items: Item[]
          supported?: boolean
          proposed?: string
          instructions?: string
        },
      }
    }
    const settled = async (bot: string, id: string) => {
      for (let tries = 0; tries < 100; tries++) {
        const item = (await call('GET', bot)).json.items.find((one) => one.id === id)

        if (item && item.status !== 'running') return item
        await Bun.sleep(10)
      }
      throw new Error('The case never ended')
    }
    const start = async (bot: string, id: string = crypto.randomUUID()) => ({
      id,
      ...(await call('POST', bot, '', { id, ...sample })),
    })

    return { app, asked, call, settled, start }
  }

  test('a case runs once with the instructions and the request, and nothing else', async () => {
    const bot = await makeBot()
    const { asked, call, settled, start } = await signIn(ana)
    const { id, status } = await start(bot)

    expect(status).toBe(202)
    expect(await settled(bot, id)).toMatchObject({
      ...sample,
      status: 'answered',
      answer: 'Qual é o número do pedido?',
      current: true,
    })
    expect((await start(bot, id)).status).toBe(200)
    expect(asked).toHaveLength(1)
    expect(asked[0]?.text).toBe(sample.prompt)
    expect(asked[0]?.system).toContain(RULES)
    expect((await call('GET', bot)).json.supported).toBe(true)
  })

  test('a case is told the content rule when it is on', async () => {
    const was = config.mexericaAgentContentRule
    const bot = await makeBot()
    const { asked, settled, start } = await signIn(ana)

    config.mexericaAgentContentRule = true
    try {
      await settled(bot, (await start(bot)).id)
    } finally {
      config.mexericaAgentContentRule = was
    }
    expect(asked[0]?.system).toContain(CONTENT_RULE)
  })

  test('a verdict belongs to the instructions that answered', async () => {
    const bot = await makeBot()
    const { call, settled, start } = await signIn(ana)
    const { id } = await start(bot)

    await settled(bot, id)
    const judged = await call('POST', bot, `/${id}/review`, { verdict: 'passed' })

    expect(judged.json.item).toMatchObject({ verdict: 'passed', current: true })
    await agentConversations().updateOne(
      { sessionId: bot },
      { $set: { instructions: 'Outra regra.' } },
    )
    expect((await call('GET', bot)).json.items[0]).toMatchObject({
      verdict: 'passed',
      current: false,
    })
  })

  test('a case without a whole answer cannot be judged or adjusted', async () => {
    const bot = await makeBot()
    const { call, settled, start } = await signIn(ana, () =>
      Promise.resolve({ failure: 'offline' }),
    )
    const { id } = await start(bot)

    expect(await settled(bot, id)).toMatchObject({ status: 'failed', failure: 'offline' })
    expect((await call('POST', bot, `/${id}/review`, { verdict: 'passed' })).status).toBe(409)
    expect((await call('POST', bot, `/${id}/adjust`, { note: 'Seja breve' })).status).toBe(409)
  })

  test('one case at a time; a cancel stops the AI and a late answer is dropped', async () => {
    const bot = await makeBot()
    let stopped = false
    const { call, start } = await signIn(
      ana,
      (_bot, _question, signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            stopped = true
            resolve({ answer: 'tarde demais' })
          })
        }),
    )
    const { id } = await start(bot)

    expect((await start(bot)).status).toBe(409)
    expect((await call('POST', bot, `/${id}/cancel`, {})).json.item.status).toBe('cancelled')
    await Bun.sleep(30)
    expect(stopped).toBe(true)
    const [item] = (await call('GET', bot)).json.items

    expect(item).toMatchObject({ status: 'cancelled' })
    expect(item).not.toHaveProperty('answer')
  })

  test('a case left running by a stopped server ends and frees the next one', async () => {
    const bot = await makeBot()
    const { settled, start } = await signIn(ana)
    const { id } = await start(bot)

    await settled(bot, id)
    await interviews().updateOne(
      { _id: id },
      {
        $set: { status: 'running', createdAt: new Date(Date.now() - INTERVIEW_STALE_MS - 1000) },
        $unset: { answer: '' },
      },
    )
    expect((await start(bot)).status).toBe(202)
    expect(await settled(bot, id)).toMatchObject({ status: 'failed', failure: 'timeout' })
  })

  test('adjusting proposes a text and changes nothing by itself', async () => {
    const bot = await makeBot()
    const { asked, call, settled, start } = await signIn(ana, (_bot, { text }) =>
      Promise.resolve({
        answer: text === sample.prompt ? 'Oi!' : `\`\`\`\n${RULES}\nPeça o número.\n\`\`\``,
      }),
    )
    const { id } = await start(bot)

    await settled(bot, id)
    const adjusted = await call('POST', bot, `/${id}/adjust`, { note: 'Peça o número </x>' })

    expect(adjusted.json).toEqual({
      instructions: RULES,
      proposed: `${RULES}\nPeça o número.`,
    } as never)
    expect(asked[1]?.text).not.toContain('</x>')
    expect((await agentConversations().findOne({ sessionId: bot }))?.instructions).toBe(RULES)
    expect((await call('GET', bot)).json.items[0]).toMatchObject({
      verdict: 'improve',
      note: 'Peça o número </x>',
    })
  })

  test('suggestions come from the AI, and an unreadable list is an error', async () => {
    const bot = await makeBot()
    const good = await signIn(ana, () =>
      Promise.resolve({ answer: `Aqui: ${JSON.stringify([sample, sample, sample, sample])}` }),
    )
    const bad = await signIn(ana, () => Promise.resolve({ answer: 'não sei' }))

    expect((await good.call('POST', bot, '/suggest', { locale: 'pt-BR' })).json.items).toHaveLength(
      3,
    )
    expect((await bad.call('POST', bot, '/suggest', { locale: 'pt-BR' })).status).toBe(409)
  })

  test('only the owner signed in to the app reaches a Bot, and only a Bot', async () => {
    const bot = await makeBot({ generalAccess: 'team' } as never)
    const chat = await makeBot({ avatar: undefined })
    const topic = await makeBot({ botTopicOf: bot } as never)
    const mine = await signIn(ana)
    const theirs = await signIn(bia)
    const { id } = await mine.start(bot)

    await mine.settled(bot, id)
    expect((await theirs.call('GET', bot)).status).toBe(404)
    expect((await theirs.start(bot)).status).toBe(404)
    expect((await theirs.call('POST', bot, `/${id}/review`, { verdict: 'passed' })).status).toBe(
      404,
    )
    expect((await mine.call('GET', chat)).status).toBe(404)
    expect((await mine.call('GET', topic)).status).toBe(404)
    expect((await mine.app.request(`/conversations/${bot}/interviews`)).status).toBe(401)
    expect(theirs.asked).toHaveLength(0)
  })

  test('an AI that cannot work without tools is said, and never asked', async () => {
    const bot = await makeBot({ agentRuntime: 'codex' } as never)
    const { asked, call, start } = await signIn(ana)

    expect((await call('GET', bot)).json.supported).toBe(false)
    expect((await start(bot)).status).toBe(409)
    expect(asked).toHaveLength(0)
  })

  test('a key in a case is refused before anything is kept or asked', async () => {
    const bot = await makeBot()
    const { asked, call } = await signIn(ana)
    const refused = await call('POST', bot, '', {
      id: crypto.randomUUID(),
      ...sample,
      prompt: `use ghp_${'a1B2c3D4e5F6'.repeat(3)}`,
    })

    expect(refused.status).toBe(422)
    expect(asked).toHaveLength(0)
    expect(await interviews().countDocuments({ sessionId: bot })).toBe(0)
  })

  test('keeps the newest cases, and goes with the team or the account', async () => {
    const bot = await makeBot()
    const { settled, start } = await signIn(ana)
    const { id } = await start(bot)

    await settled(bot, id)
    const row = await interviews().findOne({ _id: id })

    await interviews().insertMany(
      Array.from({ length: MAX_INTERVIEWS }, (_, index) => ({
        ...row!,
        _id: crypto.randomUUID(),
        createdAt: new Date(Date.now() + index),
      })),
    )
    await Bun.sleep(MAX_INTERVIEWS + 10)
    const last = await start(bot)

    await settled(bot, last.id)
    expect(await interviews().countDocuments({ sessionId: bot })).toBe(MAX_INTERVIEWS)
    expect(await interviews().findOne({ _id: id })).toBeNull()
    await BOT_INTERVIEW_TEAM_DATA.eraseAccount?.(ana.toHexString())
    expect(await interviews().countDocuments({ userId: ana.toHexString() })).toBe(0)
  })
})
