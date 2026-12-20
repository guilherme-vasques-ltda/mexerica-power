// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { createJevBudget } from './budget'
import { createSkybergaDecideHandler } from './jev-decide'

const owner = { deviceId: 'desk', userId: 'person', conversationId: 'chat' }
const grant = { ...owner, sessionId: 'session', generation: 1, mode: 'act' }
const candidate = { id: 'c1', role: 'AXButton', label: 'Save', description: '', title: '' }
const input = {
  grant,
  requestId: 'req',
  action: 'click',
  consent: true,
  floor: 'approval',
  role: 'AXButton',
  label: 'Save',
  candidates: [candidate, { ...candidate, id: 'c2' }],
}
const body = (value: unknown = input, signal?: AbortSignal) =>
  new Request('https://app.test/teams/team/skyberga/decide', {
    method: 'POST',
    body: JSON.stringify(value),
    signal,
  })
const response = (skip = 0, risk = 0) =>
  Response.json({
    model: 'jev-1.14.0',
    answers: {
      candidate: { type: 'choice', choice: 'c1', confidence: 0.95 },
      must_abstain: { type: 'noul', noul: skip },
      needs_approval: { type: 'noul', noul: risk },
    },
    usage: { input_tokens: 18 },
  })
const settings = {
  enabled: () => true,
  authenticate: async () => ({ owner, authorize: async () => ({ active: true, consent: true }) }),
}

function budget(cap: number) {
  const values = new Map<string, number>()
  const reserve = createJevBudget(cap, async (key, units, limit) => {
    const current = values.get(key) ?? 0

    if (current > limit || current + units < 0) return false
    values.set(key, current + units)

    return true
  })

  return { values, reserve }
}

test('Cloud requires its own live consent, owner, closed schema and a streaming 32 KiB maximum', async () => {
  let calls = 0
  let consent = false
  let active = true
  const endpoint = createSkybergaDecideHandler({
    ...settings,
    authenticate: async () => ({ owner, authorize: async () => ({ active, consent }) }),
    reserve: budget(50000).reserve,
    nanoUsdPerToken: 1,
    meter: async () => undefined,
    ask: async () => {
      calls++

      return response()
    },
  })

  expect((await endpoint('team', body())).status).toBe(403)
  consent = true
  active = false
  expect((await endpoint('team', body())).status).toBe(403)
  active = true
  expect((await endpoint('team', body({ ...input, consent: false }))).status).toBe(403)
  expect(
    (await endpoint('team', body({ ...input, grant: { ...grant, userId: 'other' } }))).status,
  ).toBe(403)
  expect((await endpoint('team', body({ ...input, state: 'AXValue' }))).status).toBe(400)
  expect(
    (
      await endpoint(
        'team',
        body({ ...input, candidates: [{ ...candidate, value: 'extra' }, input.candidates[1]] }),
      )
    ).status,
  ).toBe(400)
  expect((await endpoint('team', body({ ...input, label: '😀'.repeat(9000) }))).status).toBe(413)
  expect(calls).toBe(0)
  expect((await endpoint('team', body())).status).toBe(200)
  expect(calls).toBe(1)
})

test('the per-user atomic hold precedes concurrent calls and a confirmed rejection releases it', async () => {
  const storage = budget(1000)
  const entered = Promise.withResolvers<void>()
  const started = new AbortController()
  let calls = 0
  const endpoint = createSkybergaDecideHandler({
    ...settings,
    reserve: storage.reserve,
    nanoUsdPerToken: 1,
    meter: async () => undefined,
    ask: async (_body, signal) => {
      if (++calls > 1) return response()
      entered.resolve()

      return new Promise((resolve) =>
        signal.addEventListener('abort', () => resolve(new Response(null, { status: 429 })), {
          once: true,
        }),
      )
    },
  })
  const one = endpoint('team', body(input, started.signal))

  await entered.promise
  const contenders = await Promise.all(Array.from({ length: 5 }, () => endpoint('team', body())))

  expect(contenders.map((value) => value.status)).toEqual([429, 429, 429, 429, 429])
  expect(calls).toBe(1)
  started.abort()
  expect((await one).status).toBe(499)
  expect([...storage.values.values()]).toEqual([0])
  expect((await endpoint('team', body())).status).toBe(200)
  expect([...storage.values.values()]).toEqual([18])
})

test('Jev can elevate or abstain and never lowers the local floor, with metering scoped to the session', async () => {
  const metered: unknown[] = []
  let skip = 0
  let risk = 0
  let calls = 0
  const endpoint = createSkybergaDecideHandler({
    ...settings,
    reserve: budget(50000).reserve,
    nanoUsdPerToken: 1,
    ask: async (raw) => {
      const parsed = JSON.parse(raw)

      expect(parsed.model).toBe('jev-1.14.0')
      expect(parsed.questions.must_abstain.type).toBe('noul')
      calls++

      return response(skip, risk)
    },
    meter: async (use) => {
      metered.push(use)
    },
  })

  expect(await (await endpoint('team', body({ ...input, floor: 'deny' }))).json()).toMatchObject({
    status: 'abstained',
  })
  expect(calls).toBe(0)
  expect(await (await endpoint('team', body())).json()).toMatchObject({
    status: 'decided',
    risk: 'approval',
  })
  risk = 0.9
  expect(await (await endpoint('team', body({ ...input, floor: 'allow' }))).json()).toMatchObject({
    risk: 'approval',
  })
  skip = 0.95
  expect(await (await endpoint('team', body())).json()).toMatchObject({
    status: 'abstained',
    reason: 'ambiguous',
  })
  expect(metered).toHaveLength(3)
  expect(metered[0]).toMatchObject({
    sessionId: 'session',
    payerUserId: 'person',
    teamId: 'team',
    inputTokens: 18,
  })
})

test('a lost transport after handoff preserves the conservative budget charge', async () => {
  const storage = budget(1000)
  const endpoint = createSkybergaDecideHandler({
    ...settings,
    reserve: storage.reserve,
    nanoUsdPerToken: 1,
    meter: async () => undefined,
    ask: async () => {
      throw new Error('transport lost after sending')
    },
  })

  expect((await endpoint('team', body())).status).toBe(503)
  expect([...storage.values.values()][0]).toBeGreaterThan(0)
  expect((await endpoint('team', body())).status).toBe(429)
})

test('C.1 an unconfigured gateway neither reserves nor meters budget for repeated attempts', async () => {
  let reservations = 0
  let charges = 0
  let gateway = { url: 'https://gateway.ai.cloudflare.com/v1/test/jev', token: '' }
  const endpoint = createSkybergaDecideHandler({
    ...settings,
    gatewayConfig: () => gateway,
    reserve: async () => {
      reservations++

      return null
    },
    meter: async () => {
      charges++
    },
  })

  expect((await endpoint('team', body())).status).toBe(503)
  gateway = { url: '', token: 'fixture' }
  expect((await endpoint('team', body())).status).toBe(503)
  gateway = { url: 'https://other.invalid/', token: 'fixture' }
  expect((await endpoint('team', body())).status).toBe(503)
  expect(reservations).toBe(0)
  expect(charges).toBe(0)
})

for (const boundary of ['settle', 'meter'] as const) {
  test('C.1 the Cloud discards a decision revoked during ' + boundary, async () => {
    let active = true
    let metered = false
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const hold = async () => {
      entered.resolve()
      await release.promise
    }
    const endpoint = createSkybergaDecideHandler({
      ...settings,
      authenticate: async () => ({ owner, authorize: async () => ({ active, consent: true }) }),
      reserve: async () => async () => {
        if (boundary === 'settle') await hold()
      },
      ask: async () => response(),
      meter: async () => {
        metered = true
        if (boundary === 'meter') await hold()
      },
    })
    const pending = endpoint('team', body())

    await entered.promise
    active = false
    release.resolve()
    const result = await pending

    expect(metered).toBe(true)
    expect(result.status).toBe(403)
    expect(await result.json()).toEqual({ reason: 'offline' })
  })
}
