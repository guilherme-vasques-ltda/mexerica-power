import assert from 'node:assert/strict'
import { test } from 'node:test'

import { answeredInTime, servicesNeedReview } from './services.ts'

import type { DestinationService } from './services.ts'

const needs = (item: Partial<DestinationService>) =>
  servicesNeedReview({
    revision: 'one',
    items: [{ kind: 'connection', key: 'agenda', state: 'available', ...item }],
  })

test('a check that never answers ends, and an answer in time is kept', async () => {
  await assert.rejects(answeredInTime(new Promise(() => {}), 5))
  assert.equal(await answeredInTime(Promise.resolve('ok'), 1_000), 'ok')
})

test('only a loss or a doubt about the destination asks first', () => {
  assert.equal(servicesNeedReview(undefined), false)
  assert.equal(needs({}), false)
  assert.equal(needs({ state: 'read_only' }), false)
  assert.equal(needs({ state: 'unavailable', reason: 'reconnect' }), true)
  assert.equal(needs({ state: 'unavailable', reason: 'reconnect', already: true }), false)
  assert.equal(needs({ state: 'unverified', reason: 'unread' }), true)
  assert.equal(needs({ key: 'other', state: 'unverified', reason: 'not_listed' }), false)
  assert.equal(needs({ kind: 'computer', key: 'browser', state: 'unverified' }), false)
  assert.equal(needs({ kind: 'computer', key: 'whatsapp', state: 'unverified' }), true)
  assert.equal(needs({ kind: 'computer', state: 'unavailable', reason: 'not_selected' }), false)
})
