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

import { BERGA_SOURCE } from '../berga/marker'
import { INTERVIEWS_PER_DAY } from '../bot-interview/access'
import { INTERVIEW_STALE_MS, interviews } from '../bot-interview/store'
import { eraseRows } from '../bot-deletion/rows'
import { deleteInstructionVersion, instructionVersions } from '../instruction-versions/store'
import { BOT_COMPARISON_TEAM_DATA } from '../team-data/bot-comparison-data'
import { keyCheckCounters } from '../voice/key-store'

import { instructionCompareCapabilities } from './capability'
import { createInstructionCompareRoutes } from './routes'
import { comparisons } from './store'

import type { ComparisonAsk } from './run'
import type { Side } from './store'
import type { comparisonView } from './view'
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
const OLD = 'Confirme antes de enviar.'
const NEW = 'Confirme antes de enviar e seja breve.'

type View = ReturnType<typeof comparisonView>
type Body = {
  item: View
  comparison?: View
  supported?: boolean
  beforeRevision?: number
  afterRevision?: number
  cases: { id: string; prompt: string }[]
  code?: string
  error?: { code?: string }
}
type Question = Parameters<ComparisonAsk>[1]

const answerFor = ({ system, text }: Question) =>
  `${system.includes(NEW) ? 'depois' : 'antes'}: ${text}`
const fixed: ComparisonAsk = (_bot, question) => Promise.resolve({ answer: answerFor(question) })

describe.skipIf(!hasMongo)('Comparing instructions with real sessions and MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_compare_${new ObjectId().toHexString()}`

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

  /** A Bot of Ana's with two versions of its instructions and approved cases. */
  async function makeBot(patch: Partial<AgentConversation> = {}, approved = 5) {
    const sessionId = crypto.randomUUID()
    const userId = ana.toHexString()
    const now = new Date()

    await keyCheckCounters().deleteMany({})
    await agentConversations().insertOne({
      sessionId,
      userId,
      teamId: team,
      title: 'Atendimento',
      avatar: 'base',
      isBot: true,
      instructions: NEW,
      generalAccess: 'none',
      createdAt: now,
      updatedAt: now,
      ...patch,
    } as unknown as AgentConversation)
    await instructionVersions().insertMany(
      [OLD, NEW].map((instructions, index) => ({
        _id: crypto.randomUUID(),
        sessionId,
        userId,
        teamId: team,
        revision: index + 1,
        instructions,
        source: 'person' as const,
        createdAt: now,
      })),
    )
    const caseIds = Array.from({ length: approved }, () => crypto.randomUUID())

    if (approved > 0)
      await interviews().insertMany(
        caseIds.map((_id, index) => ({
          _id,
          sessionId,
          userId,
          teamId: team,
          title: `Caso ${index}`,
          prompt: `Pedido ${index}`,
          watch: '',
          status: 'answered' as const,
          instructionsHash: '',
          answer: 'ok',
          verdict: 'passed' as const,
          createdAt: new Date(now.getTime() + index),
        })),
      )

    return { sessionId, caseIds }
  }

  async function signIn(
    person: ObjectId,
    { ask = fixed, side = 'a' as Side, extra = {} as Record<string, unknown> } = {},
  ) {
    const token = await createUserSession(person.toHexString())
    const asked: Question[] = []
    const app = new Hono<{ Variables: AuthVariables }>()

    app.onError(errorHandler)
    app.use('*', requireAuth)
    app.use('*', async (c, next) => {
      for (const [key, value] of Object.entries(extra)) c.set(key as never, value as never)
      await next()
    })
    app.route(
      '/',
      createInstructionCompareRoutes({
        teamOf: () => Promise.resolve(team),
        newSide: () => side,
        ask: (bot, question, signal) => {
          asked.push(question)

          return ask(bot, question, signal)
        },
      }),
    )
    const call = async (method: string, bot: string, path = '', body?: unknown) => {
      const response = await app.request(`/conversations/${bot}/comparisons${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await response.text()

      return {
        status: response.status,
        cache: response.headers.get('Cache-Control'),
        text,
        json: JSON.parse(text) as Body,
      }
    }
    const start = async (
      bot: { sessionId: string; caseIds: string[] },
      patch: Record<string, unknown> = {},
    ) => {
      const id = crypto.randomUUID()
      const body = {
        id,
        caseIds: bot.caseIds.slice(0, 3),
        beforeRevision: 1,
        afterRevision: 2,
        ...patch,
      }

      return { body, ...(await call('POST', bot.sessionId, '', body)), id: body.id }
    }
    const settled = async (bot: string, id: string) => {
      for (let tries = 0; tries < 200; tries++) {
        const read = await call('GET', bot, `/${id}`)

        if (read.json.item.status !== 'running') return read
        await Bun.sleep(10)
      }
      throw new Error('The comparison never ended')
    }
    const choose = (bot: string, id: string, caseId: string, choice: Side | 'tie') =>
      call('POST', bot, `/${id}/choices`, { caseId, choice })

    return { app, asked, call, start, settled, choose }
  }

  test('offers the two versions and the approved cases, newest first and once per prompt', async () => {
    const bot = await makeBot({}, 7)

    await interviews().updateOne({ _id: bot.caseIds[6] }, { $set: { prompt: 'Pedido 5' } })
    await interviews().updateOne({ _id: bot.caseIds[4] }, { $set: { verdict: 'improve' } })
    const { call } = await signIn(ana)
    const offer = await call('GET', bot.sessionId)

    expect(offer.cache).toBe('no-store')
    expect(offer.json).toMatchObject({ supported: true, beforeRevision: 1, afterRevision: 2 })
    expect(offer.json.cases.map(({ id }) => id)).toEqual(
      [6, 3, 2, 1, 0].map((n) => bot.caseIds[n]!),
    )
    expect(offer.json.comparison).toBeUndefined()
  })

  test('asks each case with both texts, without tools, and reveals after the last choice', async () => {
    const bot = await makeBot()
    const { asked, call, start, settled, choose } = await signIn(ana, { side: 'b' })
    const { id, status } = await start(bot)

    expect(status).toBe(202)
    const ready = (await settled(bot.sessionId, id)).json.item

    expect(asked).toHaveLength(6)
    for (const question of asked)
      expect(Object.keys(question).sort((x, y) => x.localeCompare(y))).toEqual(['system', 'text'])
    expect(ready).toMatchObject({ status: 'choosing', progress: { done: 6, total: 6 } })
    expect(ready.cases[0]?.answers).toEqual({ a: 'antes: Pedido 0', b: 'depois: Pedido 0' })
    expect((await call('GET', bot.sessionId)).json.comparison?.id).toBe(id)

    await choose(bot.sessionId, id, bot.caseIds[0]!, 'a')
    await choose(bot.sessionId, id, bot.caseIds[0]!, 'b')
    const second = await choose(bot.sessionId, id, bot.caseIds[1]!, 'a')

    expect(second.text).not.toContain('newSide')
    expect(second.text).not.toContain('totals')
    const last = await choose(bot.sessionId, id, bot.caseIds[2]!, 'tie')

    expect(last.json.item.status).toBe('finished')
    expect(last.json.item.cases.map((each) => each.newSide)).toEqual(['b', 'b', 'b'])
    expect(last.json.item.totals).toEqual({ new: 1, old: 1, tie: 1, same: 0 })
    expect((await choose(bot.sessionId, id, bot.caseIds[0]!, 'a')).status).toBe(409)
    expect((await call('GET', bot.sessionId, `/${id}`)).json.item.cases[0]?.choice).toBe('b')
    expect((await agentConversations().findOne({ sessionId: bot.sessionId }))?.instructions).toBe(
      NEW,
    )
  })

  test('before the last choice nothing tells the sides apart, also when a call fails', async () => {
    /** Every response of one whole comparison, with the drawn side fixed. */
    async function record(side: Side) {
      const bot = await makeBot()
      let calls = 0
      const { call, start, settled, choose } = await signIn(ana, {
        side,
        ask: (_bot, question) =>
          Promise.resolve(++calls === 4 ? { failure: 'timeout' } : { answer: answerFor(question) }),
      })
      const started = await start(bot)
      const stopped = await settled(bot.sessionId, started.id)
      const resumed = await call('POST', bot.sessionId, `/${started.id}/resume`, {})
      const ready = await settled(bot.sessionId, started.id)
      const responses = [started, stopped, resumed, ready]

      for (const caseId of bot.caseIds.slice(0, 2))
        responses.push(await choose(bot.sessionId, started.id, caseId, 'tie'))
      responses.push(await call('GET', bot.sessionId))

      return responses.map(({ status, text }) => {
        let same = text
          .replaceAll(started.id, 'ID')
          .replaceAll(/"createdAt":"[^"]+"/gu, '"createdAt":""')

        bot.caseIds.forEach((caseId, index) => {
          same = same.replaceAll(caseId, `CASE${index}`)
        })

        return { status, body: JSON.parse(same) as Body }
      })
    }
    const swapped = (responses: Awaited<ReturnType<typeof record>>) =>
      JSON.stringify(responses, (key, value: unknown) => {
        if (key !== 'answers') return value
        const { a, b } = value as { a: string; b: string }

        return { a: b, b: a }
      })
    const one = await record('a')
    const other = await record('b')

    expect(one[1]?.body.item).toMatchObject({ status: 'stopped', failure: 'timeout' })
    expect(one[3]?.body.item.status).toBe('choosing')
    expect(swapped(one)).toBe(JSON.stringify(other))
    for (const { body } of [...one, ...other]) {
      expect(JSON.stringify(body)).not.toContain('newSide')
      expect(JSON.stringify(body)).not.toContain('totals')
    }
  })

  test('equal answers need no choice, and all equal finish by themselves', async () => {
    const bot = await makeBot()
    const some = await signIn(ana, {
      ask: (_bot, question) =>
        Promise.resolve({
          answer:
            question.text === 'Pedido 0' ? answerFor(question) : ` mesma\n  coisa ${question.text}`,
        }),
    })
    const first = await some.start(bot)
    const ready = (await some.settled(bot.sessionId, first.id)).json.item

    expect(ready.cases.map((each) => each.same ?? false)).toEqual([false, true, true])
    expect((await some.choose(bot.sessionId, first.id, bot.caseIds[1]!, 'a')).status).toBe(409)
    const done = await some.choose(bot.sessionId, first.id, bot.caseIds[0]!, 'a')

    expect(done.json.item.totals).toEqual({ new: 1, old: 0, tie: 0, same: 2 })

    let calls = 0
    const all = await signIn(ana, {
      ask: () => Promise.resolve({ answer: ++calls % 2 ? 'igual  a' : ' igual a ' }),
    })
    const second = await all.start(bot)
    const finished = (await all.settled(bot.sessionId, second.id)).json.item

    expect(finished).toMatchObject({ status: 'finished', totals: { same: 3 } })
  })

  test('only the owner signed in to the app reaches it, and only on a Bot', async () => {
    const bot = await makeBot({ generalAccess: 'team' } as never)
    const mine = await signIn(ana)
    const { id } = await mine.start(bot)

    await mine.settled(bot.sessionId, id)
    const refused = async (who: typeof mine, sessionId: string, status: number) => {
      const target = { ...bot, sessionId }
      const body = { caseId: bot.caseIds[0], choice: 'a' }

      expect((await who.call('GET', sessionId)).status).toBe(status)
      expect((await who.start(target)).status).toBe(status)
      expect((await who.call('GET', sessionId, `/${id}`)).status).toBe(status)
      expect((await who.call('POST', sessionId, `/${id}/stop`, {})).status).toBe(status)
      expect((await who.call('POST', sessionId, `/${id}/resume`, {})).status).toBe(status)
      expect((await who.call('POST', sessionId, `/${id}/choices`, body)).status).toBe(status)
      expect(who.asked).toHaveLength(who === mine ? 6 : 0)
    }
    const topic = await makeBot({ botTopicOf: bot.sessionId } as never)
    const berga = await makeBot({ metadata: { source: BERGA_SOURCE } } as never)

    await refused(await signIn(bia), bot.sessionId, 404)
    await refused(mine, topic.sessionId, 404)
    await refused(mine, berga.sessionId, 404)
    for (const extra of [
      { cliToken: { id: 'x' } },
      { agentRun: { id: 'x' } },
      { previewConversationOwnerUserId: ana.toHexString() },
      { sessionId: undefined },
    ])
      await refused(await signIn(ana, { extra }), bot.sessionId, 403)
    expect((await mine.app.request(`/conversations/${bot.sessionId}/comparisons`)).status).toBe(401)
  })

  test('refuses the wrong cases, stale versions and an AI that needs tools', async () => {
    const bot = await makeBot({}, 6)
    const { asked, start } = await signIn(ana)
    const [a, b, c] = bot.caseIds

    expect((await start(bot, { caseIds: [a, b] })).status).toBe(400)
    expect((await start(bot, { caseIds: bot.caseIds })).status).toBe(400)
    expect((await start(bot, { caseIds: [a, b, b] })).status).toBe(400)
    expect((await start(bot, { caseIds: [a, b, crypto.randomUUID()] })).status).toBe(409)
    expect((await start(bot, { afterRevision: 1, beforeRevision: 1 })).status).toBe(409)
    expect((await start(bot, { beforeRevision: 2 })).status).toBe(409)
    expect((await start(bot, { beforeRevision: 9 })).status).toBe(409)
    await instructionVersions().updateOne(
      { sessionId: bot.sessionId, revision: 1 },
      { $set: { instructions: NEW } },
    )
    expect((await start(bot, { caseIds: [a, b, c] })).status).toBe(409)

    const other = await makeBot({ agentRuntime: 'codex' } as never)
    const unsupported = await start(other)

    expect(unsupported.status).toBe(409)
    expect(unsupported.text).toContain('interview_unsupported')
    expect(asked).toHaveLength(0)
    expect(await comparisons().countDocuments({ sessionId: bot.sessionId })).toBe(0)
  })

  test('the same start runs once, one comparison at a time, and stop and resume ask only the rest', async () => {
    const bot = await makeBot()
    let held = true
    let stopped = false
    let calls = 0
    const { asked, call, start, settled } = await signIn(ana, {
      ask: (_bot, question, signal) => {
        if (++calls !== 4 || !held) return Promise.resolve({ answer: answerFor(question) })

        return new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            stopped = true
            resolve({ answer: 'tarde demais' })
          })
        })
      },
    })
    const first = await start(bot)

    while (asked.length < 4) await Bun.sleep(10)
    expect((await call('POST', bot.sessionId, '', first.body)).status).toBe(200)
    const busy = await start(bot)

    expect(busy.status).toBe(409)
    expect(busy.text).toContain('interview_running')
    const halted = await call('POST', bot.sessionId, `/${first.id}/stop`, {})

    expect(halted.json.item).toMatchObject({ status: 'stopped', progress: { done: 3, total: 6 } })
    await Bun.sleep(30)
    expect(stopped).toBe(true)
    held = false
    expect((await call('POST', bot.sessionId, `/${first.id}/resume`, {})).status).toBe(202)
    const done = await settled(bot.sessionId, first.id)

    expect(done.json.item.status).toBe('choosing')
    expect(done.text).not.toContain('tarde demais')
    expect(asked).toHaveLength(7)
    expect((await call('POST', bot.sessionId, `/${first.id}/resume`, {})).status).toBe(200)
    expect(asked).toHaveLength(7)
  })

  test('a run left behind by a stopped server is released by its heartbeat, not its age', async () => {
    const bot = await makeBot()
    const { start, settled, call } = await signIn(ana)
    const { id } = await start(bot)

    await settled(bot.sessionId, id)
    const long = new Date(Date.now() - INTERVIEW_STALE_MS - 1000)

    await comparisons().updateOne({ _id: id }, { $set: { status: 'running', createdAt: long } })
    expect((await call('GET', bot.sessionId, `/${id}`)).json.item.status).toBe('running')
    await comparisons().updateOne({ _id: id }, { $set: { heartbeatAt: long } })
    expect((await call('GET', bot.sessionId, `/${id}`)).json.item.status).toBe('stopped')
  })

  test('each call counts in the day of the interview, also when it ends midway', async () => {
    const bot = await makeBot()
    const { asked, start, settled, call } = await signIn(ana)
    const window = Math.floor(Date.now() / 86_400_000)
    const counter = `bot-interview:${ana.toHexString()}:${window}`

    await keyCheckCounters().insertOne({
      _id: counter,
      count: INTERVIEWS_PER_DAY - 2,
      expiresAt: new Date(Date.now() + 86_400_000),
    } as never)
    const { id } = await start(bot)
    const midway = (await settled(bot.sessionId, id)).json.item

    expect(midway).toMatchObject({
      status: 'stopped',
      failure: 'limit',
      progress: { done: 2, total: 6 },
    })
    expect(asked).toHaveLength(2)
    const refused = await call('POST', bot.sessionId, `/${id}/resume`, {})

    expect(refused.status).toBe(429)
    expect(refused.text).toContain('interview_limit')
    expect((await start(bot)).status).toBe(429)
    await keyCheckCounters().deleteMany({})
    await call('POST', bot.sessionId, `/${id}/resume`, {})
    expect((await settled(bot.sessionId, id)).json.item.status).toBe('choosing')
    expect(asked).toHaveLength(6)
    expect((await keyCheckCounters().findOne({ _id: counter }))?.count).toBe(4)
  })

  test('a deleted version takes its comparisons, and a run going on writes nothing back', async () => {
    const bot = await makeBot()
    const other = await makeBot()
    const userId = ana.toHexString()
    let release = () => {}
    const kept = await signIn(ana)
    const keptId = (await kept.start(other)).id

    await kept.settled(other.sessionId, keptId)
    const { asked, start, call } = await signIn(ana, {
      ask: (_bot, question) =>
        new Promise((resolve) => {
          release = () => resolve({ answer: answerFor(question) })
        }),
    })
    const { id } = await start(bot)

    while (asked.length < 1) await Bun.sleep(10)
    expect(await deleteInstructionVersion(bot.sessionId, userId, 1)).toBe('deleted')
    release()
    await Bun.sleep(50)
    expect(asked).toHaveLength(1)
    expect(await comparisons().countDocuments({ sessionId: bot.sessionId })).toBe(0)
    expect((await call('GET', bot.sessionId, `/${id}`)).status).toBe(404)
    expect(await comparisons().countDocuments({ sessionId: other.sessionId })).toBe(1)
  })

  test('newer instructions without a version leave nothing to compare', async () => {
    const bot = await makeBot({ instructions: 'Texto que nenhuma versão guardou.' })
    const { asked, call, start } = await signIn(ana)
    const offer = (await call('GET', bot.sessionId)).json
    const refused = await start(bot)

    expect(offer.beforeRevision).toBeUndefined()
    expect(offer.afterRevision).toBeUndefined()
    expect(refused.status).toBe(409)
    expect(refused.text).toContain('conflict')
    expect(asked).toHaveLength(0)
  })

  test('switched off, it is not announced and every route is not found', async () => {
    const bot = await makeBot()
    const { asked, call, start } = await signIn(ana)
    const id = crypto.randomUUID()
    const was = config.mexericaInstructionCompare

    config.mexericaInstructionCompare = false
    try {
      expect(instructionCompareCapabilities()).toEqual({})
      expect((await call('GET', bot.sessionId)).status).toBe(404)
      expect((await start(bot)).status).toBe(404)
      expect((await call('GET', bot.sessionId, `/${id}`)).status).toBe(404)
      for (const action of ['stop', 'resume'])
        expect((await call('POST', bot.sessionId, `/${id}/${action}`, {})).status).toBe(404)
      const body = { caseId: bot.caseIds[0], choice: 'a' }

      expect((await call('POST', bot.sessionId, `/${id}/choices`, body)).status).toBe(404)
    } finally {
      config.mexericaInstructionCompare = was
    }
    expect(instructionCompareCapabilities()).toEqual({ instructionCompare: 1 })
    expect(asked).toHaveLength(0)
  })

  test('goes with the Bot, the account and the team', async () => {
    const run = async () => {
      const bot = await makeBot()
      const { start, settled } = await signIn(ana)

      await settled(bot.sessionId, (await start(bot)).id)

      return bot.sessionId
    }
    const left = (sessionId: string) => comparisons().countDocuments({ sessionId })
    const deleted = await run()

    await eraseRows({
      _id: deleted,
      teamId: team,
      userId: ana.toHexString(),
      sessionIds: [deleted],
    })
    expect(await left(deleted)).toBe(0)
    const account = await run()

    await BOT_COMPARISON_TEAM_DATA.eraseAccount?.(ana.toHexString())
    expect(await left(account)).toBe(0)
    const whole = await run()

    await BOT_COMPARISON_TEAM_DATA.eraseTeam?.(team)
    expect(await left(whole)).toBe(0)
  })
})
