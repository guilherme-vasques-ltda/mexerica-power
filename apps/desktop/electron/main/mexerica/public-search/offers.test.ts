import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createPublicSearch } from './offers.ts'

const scope = { teamId: 'team-1', sessionId: 'session-1' }
const request = { v: 1, query: 'clima em Curitiba', maxCostMicros: 300_000 } as const
const base = 1_800_000_000_000

function setup(answers: Record<string, () => unknown> = {}) {
  const calls: { method: string; route: string; body?: unknown }[] = []
  const clock = { now: base, account: 'ana' }
  const search = createPublicSearch({
    now: () => clock.now,
    account: async () => clock.account,
    call: async (method, route, body) => {
      calls.push({ method, route, body })
      const key = route.split('?')[0].split('/').pop() ?? ''
      const answer = answers[key]

      if (answer) return answer()
      if (key === 'preview')
        return {
          v: 1,
          offerId: 'offer-1',
          query: request.query,
          connection: { provider: 'anthropic', label: 'Claude', model: 'claude-sonnet-5-5' },
          payer: 'connection_owner',
          currency: 'USD',
          requestedMaxCostMicros: 300_000,
          maxCostMicros: 300_000,
          reservedCostMicros: 250_000,
          actualCostMicros: null,
          expiresAt: clock.now + 60_000,
        }
      if (key === 'confirm')
        return { v: 1, requestId: 'req-1', status: 'accepted', actualCostMicros: null }

      return { v: 1, available: true }
    },
  })

  return { search, calls, clock }
}

const httpError = (status: number) => Object.assign(new Error('x'), { status })

test('availability reads the team-scoped route and hides on any failure', async () => {
  const { search, calls } = setup()

  assert.equal(await search.available(scope), true)
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].route, '/agent/conversations/session-1/public-search?teamId=team-1')
  assert.equal(await search.available({ teamId: 'x' }), false)
  assert.equal(calls.length, 1)
  for (const answer of [
    () => ({ v: 1, available: false }),
    () => {
      throw httpError(404)
    },
    () => {
      throw new Error('net')
    },
  ]) {
    const { search: other } = setup({ 'public-search': answer })

    assert.equal(await other.available(scope), false)
  }
})

test('preview then confirm sends the exact body once, plus the offer id', async () => {
  const { search, calls } = setup()
  const previewed = await search.preview(7, scope, request)

  assert.equal(previewed.ok, true)
  assert.deepEqual(calls[0], {
    method: 'POST',
    route: '/agent/conversations/session-1/public-search/preview?teamId=team-1',
    body: request,
  })
  const confirmed = await search.confirm(7, scope, request, 'offer-1')

  assert.deepEqual(confirmed, {
    ok: true,
    accepted: { v: 1, requestId: 'req-1', status: 'accepted', actualCostMicros: null },
  })
  assert.deepEqual(calls[1], {
    method: 'POST',
    route: '/agent/conversations/session-1/public-search/confirm?teamId=team-1',
    body: { ...request, offerId: 'offer-1' },
  })
  assert.deepEqual(await search.confirm(7, scope, request, 'offer-1'), {
    ok: false,
    reason: 'expired',
  })
  assert.equal(calls.length, 2)
})

test('a changed text, limit, chat, window or account sends nothing', async () => {
  const cases: [string, (s: ReturnType<typeof setup>) => Promise<unknown>][] = [
    ['text', ({ search }) => search.confirm(7, scope, { ...request, query: 'outra' }, 'offer-1')],
    [
      'limit',
      ({ search }) => search.confirm(7, scope, { ...request, maxCostMicros: 300_001 }, 'offer-1'),
    ],
    [
      'chat',
      ({ search }) => search.confirm(7, { ...scope, sessionId: 'session-2' }, request, 'offer-1'),
    ],
    ['team', ({ search }) => search.confirm(7, { ...scope, teamId: 'team-2' }, request, 'offer-1')],
    ['window', ({ search }) => search.confirm(8, scope, request, 'offer-1')],
    [
      'account',
      (s) => {
        s.clock.account = 'bia'

        return s.search.confirm(7, scope, request, 'offer-1')
      },
    ],
  ]

  for (const [name, run] of cases) {
    const s = setup()

    await s.search.preview(7, scope, request)
    assert.deepEqual(await run(s), { ok: false, reason: 'changed' }, name)
    assert.equal(s.calls.length, 1, name)
    assert.deepEqual(
      await s.search.confirm(7, scope, request, 'offer-1'),
      { ok: false, reason: 'expired' },
      name,
    )
  }
})

test('an expired or forgotten offer sends nothing', async () => {
  const s = setup()

  await s.search.preview(7, scope, request)
  s.clock.now += 60_000
  assert.deepEqual(await s.search.confirm(7, scope, request, 'offer-1'), {
    ok: false,
    reason: 'expired',
  })
  const t = setup()

  await t.search.preview(7, scope, request)
  t.search.forget(7)
  assert.deepEqual(await t.search.confirm(7, scope, request, 'offer-1'), {
    ok: false,
    reason: 'expired',
  })
  assert.equal(s.calls.length + t.calls.length, 2)
})

test('an offer that cannot prove the limit is never held', async () => {
  const s = setup({
    preview: () => ({ v: 1, offerId: 'offer-1', query: request.query, maxCostMicros: 900_000 }),
  })

  assert.deepEqual(await s.search.preview(7, scope, request), { ok: false, reason: 'unproven' })
  assert.deepEqual(await s.search.confirm(7, scope, request, 'offer-1'), {
    ok: false,
    reason: 'expired',
  })
  assert.equal(s.calls.length, 1)
})

test('a bad request never reaches the server', async () => {
  const s = setup()

  for (const value of [
    { ...request, v: 2 },
    { ...request, query: ' padded ' },
    { ...request, maxCostMicros: 1 },
    null,
  ])
    assert.deepEqual(await s.search.preview(7, scope, value), { ok: false, reason: 'invalid' })
  assert.deepEqual(await s.search.preview(7, { teamId: 'a' }, request), {
    ok: false,
    reason: 'invalid',
  })
  assert.equal(s.calls.length, 0)
})

test('a lost confirm answer reads as unknown and is not repeated', async () => {
  for (const [answer, reason] of [
    [
      () => {
        throw new Error('network')
      },
      'unknown',
    ],
    [
      () => {
        throw httpError(502)
      },
      'unknown',
    ],
    [() => ({ v: 1, requestId: 'r', status: 'done', actualCostMicros: null }), 'unknown'],
    [
      () => {
        throw httpError(410)
      },
      'expired',
    ],
    [
      () => {
        throw httpError(402)
      },
      'refused',
    ],
  ] as const) {
    const s = setup({ confirm: answer })

    await s.search.preview(7, scope, request)
    assert.deepEqual(await s.search.confirm(7, scope, request, 'offer-1'), { ok: false, reason })
    assert.deepEqual(await s.search.confirm(7, scope, request, 'offer-1'), {
      ok: false,
      reason: 'expired',
    })
    assert.equal(s.calls.length, 2)
  }
})

test('preview refusals map to plain reasons', async () => {
  for (const [status, reason] of [
    [404, 'unavailable'],
    [422, 'invalid'],
    [403, 'refused'],
    [500, 'failed'],
  ] as const) {
    const s = setup({
      preview: () => {
        throw httpError(status)
      },
    })

    assert.deepEqual(await s.search.preview(7, scope, request), { ok: false, reason })
  }
})
