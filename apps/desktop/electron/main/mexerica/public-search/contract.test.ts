import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  microsUpToCent,
  publicSearchAccepted,
  publicSearchAvailable,
  publicSearchOffer,
  publicSearchRequest,
  publicSearchScope,
  usdInputMicros,
} from '../../../../shared/mexerica/public-search.ts'

const request = { v: 1, query: 'feriados no Brasil em 2027', maxCostMicros: 500_000 } as const
const at = 1_800_000_000_000
const offer = (patch: Record<string, unknown> = {}) => ({
  v: 1,
  offerId: 'offer_1',
  query: request.query,
  connection: { provider: 'anthropic', label: 'Claude da Ana', model: 'claude-sonnet-5-5' },
  payer: 'connection_owner',
  currency: 'USD',
  requestedMaxCostMicros: 500_000,
  maxCostMicros: 400_000,
  reservedCostMicros: 123_401,
  actualCostMicros: null,
  expiresAt: at + 90_000,
  ...patch,
})

test('only {v:1, available:true} turns the action on', () => {
  assert.equal(publicSearchAvailable({ v: 1, available: true }), true)
  for (const value of [
    { v: 1, available: false },
    { v: 2, available: true },
    { available: true },
    { v: 1, available: 'true' },
    null,
    'yes',
    [],
  ])
    assert.equal(publicSearchAvailable(value), false)
})

test('the request is trimmed and kept inside the limits', () => {
  assert.deepEqual(publicSearchRequest('  oi  ', 10_000), {
    v: 1,
    query: 'oi',
    maxCostMicros: 10_000,
  })
  assert.equal(publicSearchRequest('   ', 10_000), null)
  assert.equal(publicSearchRequest('x'.repeat(501), 10_000), null)
  assert.equal(publicSearchRequest('o\u0000i', 10_000), null)
  assert.equal(publicSearchRequest('o\u202ei', 10_000), null)
  assert.equal(publicSearchRequest('oi', 9_999), null)
  assert.equal(publicSearchRequest('oi', 5_000_001), null)
  assert.equal(publicSearchRequest('oi', 1.5), null)
  assert.equal(publicSearchRequest(1, 10_000), null)
})

test('scope ids are checked before they reach a route', () => {
  assert.deepEqual(publicSearchScope({ teamId: 't1', sessionId: 's-1' }), {
    teamId: 't1',
    sessionId: 's-1',
  })
  assert.equal(publicSearchScope({ teamId: 't1', sessionId: '../x' }), null)
  assert.equal(publicSearchScope({ teamId: '', sessionId: 's' }), null)
})

test('a proven offer is kept with a deadline of at most 120 s', () => {
  const held = publicSearchOffer(offer(), request, at)

  assert.equal(held?.deadline, at + 90_000)
  assert.equal(held?.reservedCostMicros, 123_401)
  assert.equal(
    publicSearchOffer(offer({ expiresAt: at + 600_000 }), request, at)?.deadline,
    at + 120_000,
  )
})

test('an offer that does not prove the limit for this exact request is dropped', () => {
  for (const patch of [
    { v: 2 },
    { offerId: '' },
    { offerId: 'a b' },
    { query: 'outra coisa' },
    { query: ` ${request.query}` },
    { requestedMaxCostMicros: 600_000 },
    { maxCostMicros: 600_000 },
    { maxCostMicros: 0 },
    { reservedCostMicros: 400_001 },
    { reservedCostMicros: -1 },
    { reservedCostMicros: 1.5 },
    { actualCostMicros: 0 },
    { payer: 'team' },
    { currency: 'BRL' },
    { connection: { provider: 'openai', label: 'x', model: 'y' } },
    { connection: { provider: 'anthropic', label: '', model: 'y' } },
    { expiresAt: at },
    { expiresAt: at - 1 },
    { expiresAt: 'soon' },
  ])
    assert.equal(publicSearchOffer(offer(patch), request, at), null, JSON.stringify(patch))
})

test('accepted means started and keeps the cost unknown', () => {
  assert.deepEqual(
    publicSearchAccepted({ v: 1, requestId: 'req_1', status: 'accepted', actualCostMicros: null }),
    { v: 1, requestId: 'req_1', status: 'accepted', actualCostMicros: null },
  )
  for (const value of [
    { v: 1, requestId: 'req_1', status: 'done', actualCostMicros: null },
    { v: 1, requestId: 'req_1', status: 'accepted', actualCostMicros: 10 },
    { v: 1, status: 'accepted', actualCostMicros: null },
  ])
    assert.equal(publicSearchAccepted(value), null)
})

test('dollars typed with a dot or a comma become micros', () => {
  assert.equal(usdInputMicros('0.50'), 500_000)
  assert.equal(usdInputMicros('0,5'), 500_000)
  assert.equal(usdInputMicros('2'), 2_000_000)
  assert.equal(usdInputMicros('5'), 5_000_000)
  for (const input of ['0', '0.001', '5.01', '1e3', '-1', '', 'abc', '1.234'])
    assert.equal(usdInputMicros(input), null)
})

test('a reserve is rounded up to the cent', () => {
  assert.equal(microsUpToCent(123_401), 0.13)
  assert.equal(microsUpToCent(120_000), 0.12)
  assert.equal(microsUpToCent(1), 0.01)
  assert.equal(microsUpToCent(0), 0)
})

test('the server ids and limits fit the window contract', () => {
  const id = '3f2b8c1e-7a4d-4e9b-9c2a-5d6e7f8a9b0c'

  assert.equal(publicSearchOffer(offer({ offerId: id }), request, at)?.offerId, id)
  assert.equal(
    publicSearchAccepted({ v: 1, requestId: id, status: 'accepted', actualCostMicros: null })
      ?.requestId,
    id,
  )
  assert.notEqual(publicSearchRequest('x'.repeat(500), 5_000_000), null)
  assert.equal(publicSearchRequest('x'.repeat(500), 5_000_001), null)
})
