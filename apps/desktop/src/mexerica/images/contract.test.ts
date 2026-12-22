import assert from 'node:assert/strict'
import test from 'node:test'

import { isLiftedCardPart, isPlainToolPart } from '../../components/agent/panel/toolRuns.ts'
import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'
import { isAlwaysVisiblePart } from '../activity-detail/filter.ts'
import { toolDisplayName } from '../tool-labels.ts'

import { imageOrderId, parseImageOffer, parseImageOrder, parseImageState } from './contract.ts'

import type { ToolPart } from '../../components/agent/panel/parts.ts'

const ID = '3f2b8c1e-5a4d-4e6f-8a7b-1c2d3e4f5a6b'
/** As `imageOrderView` on the server answers. */
const order = {
  id: ID,
  botId: 'bot-1',
  teamId: 'team-1',
  prompt: 'A lighthouse at dusk',
  size: 'landscape',
  width: 1024,
  height: 768,
  maxCostUsd: 0.003,
  digest: 'a'.repeat(64),
  state: 'waiting',
  mayHaveCharged: false,
}
const key = { provider: 'fal', last4: '6789', status: 'ok', checkedAt: '2026-12-21T00:00:00Z' }

test('an older server, or one with images off, offers nothing', () => {
  for (const answer of [null, {}, { images: null }, { images: { model: 'x' } }])
    assert.equal(parseImageOffer(answer), null)
})

test('an offer is read, and what a newer server adds to it is ignored', () => {
  const images = { model: 'FLUX.1 [schnell]', sizes: ['square', 'huge'], perDay: 10, video: true }

  assert.deepEqual(parseImageOffer({ images, more: 1 }), { model: 'FLUX.1 [schnell]', perDay: 10 })
})

test('the state holds the key by its last four and the Bots; a broken one is never "no key"', () => {
  assert.deepEqual(parseImageState({ keys: [key], bots: ['b1'] }), { key, bots: ['b1'] })
  assert.deepEqual(parseImageState({ keys: [], bots: [] }), { key: null, bots: [] })
  for (const broken of [null, { keys: null, bots: [] }, { keys: [key] }, { keys: [], bots: [1] }])
    assert.throws(() => parseImageState(broken))
})

test('a request reads as the server wrote it; one with a part missing cannot be confirmed', () => {
  assert.deepEqual(parseImageOrder({ ...order, expiresAt: 'x', newer: 1 }), order)
  for (const field of ['prompt', 'size', 'width', 'maxCostUsd', 'digest', 'mayHaveCharged'])
    assert.throws(() => parseImageOrder({ ...order, [field]: undefined }), field)
  assert.throws(() => parseImageOrder({ ...order, size: 'huge' }))
  assert.throws(() => parseImageOrder({ ...order, state: 'newer' }))
  assert.throws(() => parseImageOrder({ ...order, state: 'ready' }))
})

const part = (toolName: string, input: unknown) =>
  ({
    type: 'tool',
    toolCallId: 'c1',
    toolName,
    state: 'output-available',
    input,
  }) as unknown as ToolPart

test('the card is the server’s alone, and stays in sight under the answer', () => {
  const input = { mexericaImageOrder: { orderId: ID } }
  const card = part('mexerica_image_order', input)

  assert.equal(imageOrderId(card), ID)
  assert.equal(isPlainToolPart(card), false)
  assert.equal(isLiftedCardPart(card), true)
  assert.equal(isAlwaysVisiblePart(card), true)
  for (const other of [
    'image_create',
    'mcp__other__mexerica_image_order',
    'other: mexerica_image_order',
  ])
    assert.equal(imageOrderId(part(other, input)), null, other)
  for (const bad of [
    null,
    'text',
    {},
    { mexericaImageOrder: null },
    { mexericaImageOrder: { orderId: '../x' } },
    { mexericaImageOrder: { orderId: ID, prompt: 'x' } },
  ])
    assert.equal(imageOrderId(part('mexerica_image_order', bad)), null)
})

test('the call is shown by a translated label, never its name', () => {
  assert.equal(toolDisplayName('mcp__nuphos-tools__image_create'), 'Ask to create an image')
  for (const [code, texts] of Object.entries(loadAllLocalesForTest()))
    assert.ok(texts['Ask to create an image'], code)
})
