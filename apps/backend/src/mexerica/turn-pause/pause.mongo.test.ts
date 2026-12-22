// MEP-1574 against a real MongoDB: the pause is taken with one conditional update, so a double
// click, a reload, a Stop at the same moment and a Reassign each have one effect. Runs when
// TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

const owner = new ObjectId().toHexString()
const stranger = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const botA = `pause-bot-a-${teamId}`
const botB = `pause-bot-b-${teamId}`
const task = `pause-task-${teamId}`
const chat = `pause-chat-${teamId}`
const SECRET = ['sk', 'live', 'FICTICIO', '1234567890abcdefghij'].join('-')
const T0 = new Date('2026-12-21T12:00:00.000Z')

const { cancelPause, continuePause, reassignPause } = await import('./actions')
const { createTurnPauseRoutes } = await import('./routes')
const store = await import('./store')

type Deps = import('./actions').PauseActionDeps

const conversation = (sessionId: string, extra: Record<string, unknown> = {}) =>
  ({
    sessionId,
    teamId,
    userId: owner,
    title: sessionId,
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
    sessionId: botA,
    ownerUserId: owner,
    turnKey: `turn-${++seq}`,
    streamId: 'stream-1',
    code: 'repeat',
    count: 12,
    tool: 'Read',
    summary: { steps: 12, failed: 0, tools: [{ name: 'Read', count: 12 }] },
    channelId: chat,
    pausedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    ...over,
  })

  if (!pause) throw new Error('pause not opened')

  return pause
}

function fakes() {
  const calls = {
    stop: 0,
    started: [] as { data: Record<string, unknown>; text: string }[],
    released: 0,
  }
  const deps: Deps = {
    now: () => new Date(),
    stop: async () => {
      calls.stop++
    },
    startTurn: async (data, _target, text) => {
      calls.started.push({ data: { ...data }, text })
    },
    released: () => {
      calls.released++
    },
    readTarget: async (sessionId) => agentConversations().findOne({ sessionId }),
    candidates: async (pause) => (pause.channelId ? [{ sessionId: botB, title: botB }] : []),
  }

  return { calls, deps }
}

const convA = () => agentConversations().findOne({ sessionId: botA }) as Promise<never>
let conv: never

describe.skipIf(!process.env.TEST_MONGODB_URI)('a paused turn', () => {
  beforeAll(async () => {
    await connectDb()
    await store.setupTurnPauseIndexes()
    await agentConversations().insertMany([
      conversation(botA, { avatar: '05-rembrandt' }),
      conversation(botB, { avatar: '06-frida' }),
      conversation(task),
      conversation(chat, { kind: 'channel', agentSessionIds: [botA, botB] }),
    ])
  })

  beforeEach(async () => {
    await store.turnPauses().deleteMany({ teamId })
    conv = await convA()
  })

  afterAll(async () => {
    await store.turnPauses().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test('one turn is paused once, and a reload reads it back from the database', async () => {
    const first = await open({ turnKey: 'same-turn' })

    expect(await store.openTurnPause({ ...first, pausedAt: new Date() })).toBeNull()
    const again = await store.openPauseOfSession(botA)

    expect(again?._id).toBe(first._id)
    expect(again?.status).toBe('paused')
    expect(Boolean(await store.holdingPauseOfSession(botA))).toBe(true)
  })

  test('the record holds a code, a count, a tool name and a summary, and never what the tools saw', async () => {
    const pause = await open()
    const stored = JSON.stringify(await store.findTurnPause(pause._id))

    expect(stored).toContain('"code":"repeat"')
    expect(stored).not.toContain('FICTICIO')
    expect(stored).not.toContain(SECRET)
  })

  test('Continue twice, at once, starts one turn on the same session with the safe note', async () => {
    const pause = await open()
    const { calls, deps } = fakes()
    const [a, b] = await Promise.all([
      continuePause(conv, pause._id, owner, deps),
      continuePause(conv, pause._id, owner, deps),
    ])

    expect([a.kind, b.kind].sort((a, b) => a.localeCompare(b))).toEqual(['already', 'done'])
    expect(calls.started).toHaveLength(1)
    expect(calls.started[0]?.data.targetSessionId).toBe(botA)
    expect(calls.started[0]?.text).toContain('the same call to Read was made 12 times')
    expect(calls.started[0]?.text).toContain('asks again')
    expect(calls.started[0]?.text).not.toContain('FICTICIO')
    expect((await store.findTurnPause(pause._id))?.status).toBe('resumed')
    expect(Boolean(await store.holdingPauseOfSession(botA))).toBe(false)
  })

  test('Cancel twice, at once, stops once', async () => {
    const pause = await open()
    const { calls, deps } = fakes()
    const results = await Promise.all([
      cancelPause(conv, pause._id, owner, deps),
      cancelPause(conv, pause._id, owner, deps),
      cancelPause(conv, pause._id, owner, deps),
    ])

    expect(results.map((r) => r.kind).sort((a, b) => a.localeCompare(b))).toEqual([
      'already',
      'already',
      'done',
    ])
    expect(calls.stop).toBe(1)
    expect((await store.findTurnPause(pause._id))?.status).toBe('cancelled')
  })

  test('Reassign twice moves the task once, to one Bot of the group, and the first turn is reassigned', async () => {
    const pause = await open()
    const { calls, deps } = fakes()
    const [a, b] = await Promise.all([
      reassignPause(conv, pause._id, botB, owner, deps),
      reassignPause(conv, pause._id, botB, owner, deps),
    ])

    expect([a.kind, b.kind].sort((a, b) => a.localeCompare(b))).toEqual(['already', 'done'])
    expect(calls.started).toHaveLength(1)
    expect(calls.started[0]?.data).toMatchObject({ targetSessionId: botB, speaksIn: chat })
    expect(calls.started[0]?.text).toContain('Read x12')
    expect(calls.started[0]?.text).not.toContain('FICTICIO')
    expect(calls.released).toBe(1)
    const row = await store.findTurnPause(pause._id)

    expect(row).toMatchObject({ status: 'reassigned', targetSessionId: botB, settledBy: owner })
  })

  test('Reassign refuses a Bot outside the group, and a turn that was not a group task', async () => {
    const { calls, deps } = fakes()
    const grouped = await open()
    const alone = await open({ channelId: undefined })

    expect(await reassignPause(conv, grouped._id, task, owner, deps)).toEqual({
      kind: 'not_allowed',
    })
    expect(await reassignPause(conv, alone._id, botB, owner, deps)).toEqual({
      kind: 'not_allowed',
    })
    expect(calls.started).toHaveLength(0)
    expect((await store.findTurnPause(grouped._id))?.status).toBe('paused')
  })

  test('Continue against Stop: exactly one of them takes the pause', async () => {
    for (let i = 0; i < 25; i++) {
      await store.turnPauses().deleteMany({ teamId })
      const pause = await open()
      const { calls, deps } = fakes()
      const [continued, stopped] = await Promise.all([
        continuePause(conv, pause._id, owner, deps),
        store.settleOpenPauses(botA, 'cancelled', { userId: owner, via: 'stop' }),
      ])
      const row = await store.findTurnPause(pause._id)

      if (continued.kind === 'done') {
        expect(stopped).toBe(0)
        expect(row?.status).toBe('resumed')
        expect(calls.started).toHaveLength(1)
      } else {
        expect(continued.kind).toBe('conflict')
        expect(stopped).toBe(1)
        expect(row?.status).toBe('cancelled')
        expect(calls.started).toHaveLength(0)
      }
    }
  })

  test('Continue against Cancel: one effect, never both', async () => {
    for (let i = 0; i < 25; i++) {
      await store.turnPauses().deleteMany({ teamId })
      const pause = await open()
      const { calls, deps } = fakes()
      const [continued, cancelled] = await Promise.all([
        continuePause(conv, pause._id, owner, deps),
        cancelPause(conv, pause._id, owner, deps),
      ])

      expect(calls.started.length + calls.stop).toBe(1)
      expect([continued.kind, cancelled.kind].sort((a, b) => a.localeCompare(b))).toEqual([
        'conflict',
        'done',
      ])
    }
  })

  test('a pause a Stop already ended answers a late Continue with what happened', async () => {
    const pause = await open()
    const { calls, deps } = fakes()

    await store.settleOpenPauses(botA, 'cancelled', { userId: owner, via: 'stop' })
    const late = await continuePause(conv, pause._id, owner, deps)

    expect(late.kind).toBe('conflict')
    expect(calls.started).toHaveLength(0)
  })

  test('a pause nobody answered expires: it lets go of the queue and refuses a late click', async () => {
    const pause = await open({ expiresAt: new Date(Date.now() - 1_000) })
    const { calls, deps } = fakes()

    expect(Boolean(await store.holdingPauseOfSession(botA))).toBe(false)
    expect(await store.openPauseOfSession(botA)).toBeNull()
    expect((await continuePause(conv, pause._id, owner, deps)).kind).toBe('expired')
    expect(calls.started).toHaveLength(0)
  })

  test('a Continue that fails before it had any effect gives the pause back', async () => {
    const pause = await open()
    const { deps } = fakes()
    const failing: Deps = {
      ...deps,
      startTurn: async () => {
        throw new Error('runtime offline')
      },
    }

    await expect(continuePause(conv, pause._id, owner, failing)).rejects.toThrow()
    expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
  })

  test('a new message in the session carries the work on and ends the pause', async () => {
    const pause = await open()

    expect(await store.settleOpenPauses(botA, 'resumed', { userId: owner, via: 'message' })).toBe(1)
    expect(await store.findTurnPause(pause._id)).toMatchObject({
      status: 'resumed',
      via: 'message',
    })
  })

  describe('routes', () => {
    const app = (as: string, enabled = true, human = true) => {
      const hono = new Hono()
      const { deps } = fakes()

      hono.route(
        '/',
        createTurnPauseRoutes({
          enabled: () => enabled,
          actions: deps,
          identify: () => Promise.resolve({ userId: as, teamId, human }),
        }),
      )
      hono.onError(errorHandler)

      return hono
    }

    test('the server announces the capability only while the flag is on', async () => {
      const on = await app(owner).request('/mexerica-turn-pause/capabilities')
      const off = await app(owner, false).request('/mexerica-turn-pause/capabilities')

      expect(await on.json()).toEqual({
        turnPause: { version: 1, continue: true, cancel: true, reassign: true, chats: true },
      })
      expect(await off.json()).toEqual({})
    })

    test('the state a reload reads comes from the database, with the Bots to reassign to', async () => {
      const pause = await open()
      const response = await app(owner).request(`/conversations/${botA}/mexerica-turn-pause`)
      const body = (await response.json()) as { pause: Record<string, unknown> }

      expect(body.pause).toMatchObject({
        id: pause._id,
        status: 'paused',
        code: 'repeat',
        count: 12,
        tool: 'Read',
        candidates: [{ sessionId: botB }],
      })
      expect(JSON.stringify(body)).not.toContain('FICTICIO')
    })

    test('someone who cannot see the conversation can neither read nor act on its pause', async () => {
      const pause = await open()
      const read = await app(stranger).request(`/conversations/${botA}/mexerica-turn-pause`)
      const act = await app(stranger).request(
        `/conversations/${botA}/mexerica-turn-pause/${pause._id}/continue`,
        { method: 'POST' },
      )

      expect(read.status).toBe(404)
      expect(act.status).toBe(404)
      expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
    })

    test('an agent’s, a run’s or a token’s credential cannot decide, whoever it acts for', async () => {
      const pause = await open()
      const url = `/conversations/${botA}/mexerica-turn-pause/${pause._id}`

      for (const action of ['continue', 'cancel', 'reassign']) {
        const response = await app(owner, true, false).request(`${url}/${action}`, {
          method: 'POST',
          body: JSON.stringify({ targetSessionId: botB }),
        })

        expect(response.status).toBe(403)
        expect(await response.json()).toMatchObject({
          error: { code: 'human_credential_required' },
        })
      }
      expect((await store.findTurnPause(pause._id))?.status).toBe('paused')
      expect(
        (await app(owner, true, false).request(`/conversations/${botA}/mexerica-turn-pause`))
          .status,
      ).toBe(200)
    })

    test('a pause of another conversation is not reachable through this one', async () => {
      const pause = await open({ sessionId: task })
      const response = await app(owner).request(
        `/conversations/${botA}/mexerica-turn-pause/${pause._id}/cancel`,
        { method: 'POST' },
      )

      expect(response.status).toBe(404)
    })

    test('a double click answers 200 the second time and a lost race answers 409', async () => {
      const pause = await open()
      const url = `/conversations/${botA}/mexerica-turn-pause/${pause._id}`
      const first = await app(owner).request(`${url}/continue`, { method: 'POST' })
      const second = await app(owner).request(`${url}/continue`, { method: 'POST' })
      const lost = await app(owner).request(`${url}/cancel`, { method: 'POST' })

      expect(await first.json()).toEqual({ ok: true, status: 'resumed', already: false })
      expect(await second.json()).toEqual({ ok: true, status: 'resumed', already: true })
      expect(lost.status).toBe(409)
      expect(await lost.json()).toMatchObject({
        error: { code: 'turn_pause_settled', status: 'resumed' },
      })
    })

    test('an expired pause answers 410', async () => {
      const pause = await open({ expiresAt: new Date(Date.now() - 1_000) })
      const response = await app(owner).request(
        `/conversations/${botA}/mexerica-turn-pause/${pause._id}/continue`,
        { method: 'POST' },
      )

      expect(response.status).toBe(410)
    })

    test('Reassign through the route needs a Bot of the group in the body', async () => {
      const pause = await open()
      const url = `/conversations/${botA}/mexerica-turn-pause/${pause._id}/reassign`
      const bad = await app(owner).request(url, { method: 'POST', body: '{}' })
      const refused = await app(owner).request(url, {
        method: 'POST',
        body: JSON.stringify({ targetSessionId: task }),
      })
      const ok = await app(owner).request(url, {
        method: 'POST',
        body: JSON.stringify({ targetSessionId: botB }),
      })

      expect(bad.status).toBe(400)
      expect(refused.status).toBe(403)
      expect(ok.status).toBe(200)
    })
  })
})
