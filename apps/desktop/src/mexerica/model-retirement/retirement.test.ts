// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { isDirectAnthropic, modelRetirement, nextModel } from './retirement.ts'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { LocalEngine } from '../engine/contract'

type Row = LocalEngine['profiles'][number]

const before = '2027-01-21T23:59:59.999Z'
const cutoff = '2027-01-22T00:00:00Z'
const snapshot = 'claude-opus-4-5-20251101'
const alias = 'claude-opus-4-5'

const row = (over: Partial<Row> = {}): Row => ({
  instanceId: 'inst-a',
  primary: true,
  label: 'Anthropic',
  card: 'anthropic',
  model: snapshot,
  kind: 'card',
  ready: true,
  runtimeId: 'rt-direct',
  protocol: 'anthropic-messages',
  ...over,
})
const offer = (...profiles: Row[]): LocalEngine => ({ build: 'test', profiles })
const check = (
  engine: LocalEngine | null | undefined,
  model: string,
  now: string,
  id = 'rt-direct',
) => modelRetirement({ offer: engine, runtimeId: id, model, now })

test('the direct Anthropic card shows the date before the cutoff and the retirement after it', () => {
  for (const model of [snapshot, alias]) {
    assert.deepEqual(check(offer(row()), model, before), { retired: false, at: cutoff })
    assert.deepEqual(check(offer(row()), model, cutoff), { retired: true })
    assert.deepEqual(check(offer(row()), model, '2027-03-01T00:00:00Z'), { retired: true })
  }
})

test('a model without a published retirement says nothing on the direct card', () => {
  for (const model of ['claude-opus-5-5', 'claude-sonnet-4-5', 'claude-opus-4-5-preview'])
    assert.equal(check(offer(row()), model, cutoff), undefined)
})

test('gateways and own addresses carrying the same model say nothing', () => {
  const lookAlikes: Partial<Row>[] = [
    { card: 'other' },
    { card: 'openrouter', protocol: 'openai-chat' },
    { card: 'vercel-ai-gateway', protocol: 'openai-chat' },
    { card: 'other', protocol: 'anthropic-messages', label: 'api.anthropic.com.example.invalid' },
  ]

  for (const over of lookAlikes)
    for (const model of [snapshot, alias, `anthropic/${alias}`])
      for (const now of [before, cutoff])
        assert.equal(
          check(offer(row(over)), model, now),
          undefined,
          JSON.stringify({ over, model }),
        )
})

test('a card that is not this computer’s own Anthropic connection says nothing', () => {
  const others: Partial<Row>[] = [
    { primary: undefined },
    { imported: true },
    { sourceInstanceId: 'inst-remote' },
    { kind: 'managed' },
    { ready: false },
  ]

  for (const over of others) assert.equal(check(offer(row(over)), snapshot, cutoff), undefined)
})

test('missing facts never count as the direct API', () => {
  assert.equal(check(null, snapshot, cutoff), undefined)
  assert.equal(check(undefined, snapshot, cutoff), undefined)
  assert.equal(check(offer(), snapshot, cutoff), undefined)
  assert.equal(check(offer(row()), snapshot, cutoff, 'rt-gateway'), undefined)
  assert.equal(modelRetirement({ offer: offer(row()), model: snapshot, now: cutoff }), undefined)
  assert.equal(
    modelRetirement({ offer: offer(row()), runtimeId: 'rt-direct', now: cutoff }),
    undefined,
  )
  assert.equal(isDirectAnthropic(offer(row()), undefined), false)
})

test('only the matching connection decides, next to a gateway with the same model', () => {
  const engine = offer(row({ runtimeId: 'rt-gateway', card: 'openrouter' }), row())

  assert.deepEqual(check(engine, snapshot, cutoff), { retired: true })
  assert.equal(check(engine, snapshot, cutoff, 'rt-gateway'), undefined)
})

const modelOption = (currentValue: string): SessionConfigOption =>
  ({
    id: 'model',
    name: 'Model',
    kind: 'model',
    currentValue,
    options: [
      { value: snapshot, name: snapshot },
      { value: 'claude-opus-5-5', name: 'claude-opus-5-5' },
    ],
  }) as unknown as SessionConfigOption

test('the next message’s model is the one picked for it, else the chat’s own', () => {
  assert.equal(nextModel([modelOption(snapshot)]), snapshot)
  assert.equal(nextModel([modelOption(snapshot)], null), snapshot)
  assert.equal(
    nextModel([modelOption(snapshot)], [{ configId: 'model', value: 'claude-opus-5-5' }]),
    'claude-opus-5-5',
  )
  assert.equal(
    nextModel([modelOption(snapshot)], [{ configId: 'effort', value: 'high' }]),
    snapshot,
  )
  assert.equal(nextModel(undefined), undefined)
})

test('reading the notice changes no saved choice or connection', () => {
  const engine = offer(row())
  const options = [modelOption(alias)]
  const queued = [{ configId: 'model', value: snapshot }]
  const copies = structuredClone({ engine, options, queued })

  for (const value of [engine, ...engine.profiles, options, ...options, queued, ...queued])
    Object.freeze(value)
  const model = nextModel(options, queued)

  assert.deepEqual(check(engine, model ?? '', cutoff), { retired: true })
  assert.deepEqual({ engine, options, queued }, copies)
  assert.equal(model, snapshot)
})
