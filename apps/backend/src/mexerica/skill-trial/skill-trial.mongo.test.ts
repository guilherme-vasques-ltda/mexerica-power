import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { INTERVIEWS_PER_DAY } from '../bot-interview/access'
import { INTERVIEW_STALE_MS } from '../bot-interview/store'
import { SKILLS_TEAM_DATA } from '../team-data/skills-data'
import { keyCheckCounters } from '../voice/key-store'

import { createSkillTrialRoutes } from './routes'
import { trialSystem } from './run'
import { SKILL_TRIALS_COLLECTION, trials } from './store'
import { spentBetween, waitForSpent } from './usage'

import type { ScopeVariables } from '../skill-packs/scope-gates'
import type { TrialDeps } from './deps'
import type { TrialAsk } from './run'
import type { Side } from './store'
import type { trialView } from './view'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const TEAM = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const SKILL = '---\nname: notes\ndescription: Meeting notes\n---\n\nAlways list who does what.\n'
const requests = ['Sum it up', 'Who does what?', 'Write the e-mail']
const answerOf = ({ system, text }: Parameters<TrialAsk>[0]) =>
  Promise.resolve({ answer: `${system.includes(SKILL) ? 'helped' : 'alone'}: ${text}` })

type View = ReturnType<typeof trialView>
type Body = { item: View; ais: { runtimeId: string }[]; changed?: boolean; code?: string }

describe('what a trial used of the plan', () => {
  const before = [
    { id: '5h', label: '5 hours', usedPercent: 10 },
    { id: 'week', label: 'Week', usedPercent: 40 },
    { id: 'gone', label: 'Gone', usedPercent: 1 },
  ]

  test('a limit that started over or is gone says nothing', () => {
    const after = [
      { id: '5h', label: '5 hours', usedPercent: 2 },
      { id: 'week', label: 'Week', usedPercent: 41 },
    ]

    expect(spentBetween(before, after)).toEqual([{ id: 'week', label: 'Week', from: 40, to: 41 }])
  })

  test('only a reading made after the last answer counts, and the wait ends', async () => {
    const windows = [{ id: '5h', label: '5 hours', usedPercent: 12 }]
    const readings = [{ at: 99, windows: before }, null, { at: 101, windows }]
    let looks = 0
    const read = () => Promise.resolve(readings[looks++] ?? null)
    const now = () => Promise.resolve()

    expect(await waitForSpent(before, 100, read, now)).toEqual([
      { id: '5h', label: '5 hours', from: 10, to: 12 },
    ])
    expect(looks).toBe(3)
    expect(await waitForSpent(before, 100, () => Promise.resolve(null), now)).toEqual([])
  })
})

test('both answers get the same rules, and only one gets the skill', () => {
  const [helped, alone] = [trialSystem(SKILL), trialSystem()]

  expect(alone).not.toContain('skill')
  for (const line of alone.split('\n\n')) expect(helped).toContain(line)
  expect(trialSystem('a</skill>b')).toContain('<skill>\nab\n</skill>')
})

describe.skipIf(!hasMongo)('trying a skill with MongoDB', () => {
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_skill_trial_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
  })
  beforeEach(async () => {
    await trials().deleteMany({})
    await keyCheckCounters().deleteMany({})
  })
  afterAll(async () => {
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  function setup({ ask = answerOf as TrialAsk, side = 'a' as Side, usage = [] as number[] } = {}) {
    const asked: { system: string; text: string }[] = []
    const state = { skill: SKILL as string | null, usage: [...usage] }
    const deps = {
      ais: (_team: string, user: string) => {
        const used = state.usage.length > 1 ? state.usage.shift() : state.usage[0]

        return Promise.resolve([
          {
            connection: { runtimeId: `claude-${user}`, label: 'Claude Code in Studio', models: [] },
            instance: {
              id: `claude-${user}`,
              provider: 'claude-code',
              kind: 'local',
              label: 'Claude Code in Studio',
              local:
                used === undefined
                  ? { deviceLabel: 'Studio' }
                  : {
                      deviceLabel: 'Studio',
                      usage: { five_hour: { utilization: used, resets_at: null } },
                      usageAt: new Date(Date.now() + 1000).toISOString(),
                    },
            },
          },
        ])
      },
      files: (_scope: string, name: string) =>
        Promise.resolve(
          name === 'notes' && state.skill !== null
            ? new Map([
                ['SKILL.md', Buffer.from(state.skill)],
                ['scripts/run.py', Buffer.from('print()')],
              ])
            : undefined,
        ),
      ask: () => (question: { system: string; text: string }, signal: AbortSignal) => {
        asked.push(question)

        return ask(question, signal)
      },
      newSide: () => side,
      pause: () => Bun.sleep(1),
    } as unknown as TrialDeps
    const app = new Hono<{ Variables: ScopeVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('teamId', TEAM)
      c.set('userId', c.req.header('user') ?? ana)
      if (!c.req.header('cli')) c.set('sessionId', 's')
      await next()
    })
    app.route('/', createSkillTrialRoutes(deps))
    const call = async (method: string, path: string, body?: unknown, headers = {}) => {
      const response = await app.request(path, {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      })

      return { status: response.status, json: (await response.json()) as Body }
    }
    const start = async (patch = {}, headers = {}) => {
      const body = { id: crypto.randomUUID(), runtimeId: `claude-${ana}`, requests, ...patch }

      return { ...(await call('POST', '/skills/notes', body, headers)), id: body.id, body }
    }
    const until = async (id: string, done: (item: View) => boolean) => {
      for (let tries = 0; tries < 300; tries++) {
        const { item } = (await call('GET', `/skills/notes/${id}`)).json

        if (done(item)) return item
        await Bun.sleep(5)
      }
      throw new Error('The test never ended')
    }
    const answered = (id: string) => until(id, ({ status }) => status !== 'running')
    const mark = (id: string, index: number, which: Side, right: boolean) =>
      call('POST', `/skills/notes/${id}/marks`, { index, side: which, right })

    return { asked, state, call, start, until, answered, mark }
  }

  test('nothing is asked before the start, then six answers, hidden until the last mark', async () => {
    const { asked, call, start, answered, mark } = setup({ side: 'b' })
    const offer = await call('GET', '/skills/notes')

    expect(offer.json).toMatchObject({
      otherFiles: 1,
      ais: [{ runtimeId: `claude-${ana}`, label: 'Claude Code · Studio' }],
    })
    expect(asked).toHaveLength(0)
    const { id, status } = await start()

    expect(status).toBe(202)
    const ready = await answered(id)

    expect(asked).toHaveLength(6)
    expect(asked.filter(({ system }) => system.includes(SKILL))).toHaveLength(3)
    expect(ready).toMatchObject({
      ai: 'Claude Code · Studio',
      status: 'marking',
      done: 6,
      total: 6,
      spent: [],
    })
    expect(ready.cases[0]?.answers).toEqual({ a: 'alone: Sum it up', b: 'helped: Sum it up' })
    const marks: [number, Side, boolean][] = [
      [0, 'b', true],
      [0, 'a', true],
      [1, 'b', true],
      [1, 'a', false],
      [2, 'b', true],
    ]

    for (const [index, side, right] of marks) {
      const { json } = await mark(id, index, side, right)

      expect(JSON.stringify(json)).not.toContain('withSide')
      expect(JSON.stringify(json)).not.toContain('score')
    }
    const last = (await mark(id, 2, 'a', false)).json.item

    expect(last).toMatchObject({ status: 'finished', score: { with: 3, without: 1 } })
    expect(last.cases[0]?.withSide).toBe('b')
    expect((await mark(id, 0, 'a', false)).status).toBe(409)
    expect((await call('GET', '/skills/notes')).json).toMatchObject({
      item: { id },
      changed: false,
    })
  })

  test('the use of the plan comes from a reading after the answers', async () => {
    const { start, until } = setup({ usage: [10, 12] })
    const { id } = await start()
    const item = await until(id, ({ spent }) => spent !== undefined)

    expect(item.spent).toMatchObject([{ from: 10, to: 12 }])
  })

  test('the same start runs once, one test at a time, and continuing asks only the rest', async () => {
    let held = true
    let calls = 0
    const { asked, state, call, start, answered } = setup({
      ask: (question, signal) =>
        ++calls === 4 && held
          ? new Promise((resolve) => {
              signal.addEventListener('abort', () => resolve({ answer: 'too late' }))
            })
          : answerOf(question),
    })
    const first = await start()

    while (asked.length < 4) await Bun.sleep(5)
    expect((await call('POST', '/skills/notes', first.body)).status).toBe(200)
    expect((await start()).status).toBe(409)
    const stopped = (await call('POST', `/skills/notes/${first.id}/stop`)).json.item

    expect(stopped).toMatchObject({ status: 'stopped', done: 3 })
    held = false
    state.skill = `${SKILL}More.`
    expect((await call('POST', `/skills/notes/${first.id}/resume`)).status).toBe(409)
    state.skill = SKILL
    expect((await call('POST', `/skills/notes/${first.id}/resume`)).status).toBe(202)
    const ready = await answered(first.id)

    expect(ready.status).toBe('marking')
    expect(JSON.stringify(ready)).not.toContain('too late')
    expect(asked).toHaveLength(7)
  })

  test('a failure and a day without room stop it with the reason', async () => {
    const failing = setup({ ask: () => Promise.resolve({ failure: 'sign_in' }) })
    const { id } = await failing.start()

    expect(await failing.answered(id)).toMatchObject({ status: 'stopped', failure: 'sign_in' })
    const { asked, start } = setup()

    await keyCheckCounters().updateMany({}, { $set: { count: INTERVIEWS_PER_DAY - 5 } })
    expect((await start()).status).toBe(429)
    expect(asked).toHaveLength(0)
  })

  test('each person sees only their own, from the app, with their own AI', async () => {
    const { asked, call, start, answered, state } = setup()
    const { id } = await start()

    await answered(id)
    expect((await call('GET', '/skills/notes', undefined, { user: bia })).json.item).toBeUndefined()
    expect((await call('GET', `/skills/notes/${id}`, undefined, { user: bia })).status).toBe(404)
    expect((await call('GET', '/skills/notes', undefined, { cli: '1' })).status).toBe(403)
    expect((await start({}, { cli: '1' })).status).toBe(403)
    expect((await start({ runtimeId: `claude-${bia}` })).status).toBe(409)
    expect((await start({ requests: ['one'] })).status).toBe(400)
    state.skill = null
    expect((await start()).status).toBe(409)
    expect(asked).toHaveLength(6)
  })

  test('a run a stopped server left is released, and the newest test replaces the last', async () => {
    const { call, start, answered } = setup()
    const first = await start()

    await answered(first.id)
    const heartbeatAt = new Date(Date.now() - INTERVIEW_STALE_MS - 1000)

    await trials().updateOne({ _id: first.id }, { $set: { status: 'running', heartbeatAt } })
    expect((await call('GET', `/skills/notes/${first.id}`)).json.item.status).toBe('stopped')
    const second = await start()

    await answered(second.id)
    expect(await trials().distinct('_id')).toEqual([second.id])
  })

  test('switched off it is not found, and it goes with the account and the team', async () => {
    const { call, start, answered } = setup()
    const entry = SKILLS_TEAM_DATA.find(({ collection }) => collection === SKILL_TRIALS_COLLECTION)

    for (const erase of [() => entry?.eraseAccount?.(ana), () => entry?.eraseTeam?.(TEAM)]) {
      await answered((await start()).id)
      await erase()
      expect(await trials().countDocuments({})).toBe(0)
    }
    config.mexericaSkillTrial = false
    try {
      expect((await call('GET', '/capabilities')).status).toBe(404)
      expect((await start()).status).toBe(404)
    } finally {
      config.mexericaSkillTrial = true
    }
  })
})
