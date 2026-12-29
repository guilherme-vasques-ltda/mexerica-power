import assert from 'node:assert/strict'
import { test } from 'node:test'

import { routineNoticeRequest } from './routineNoticeContract.ts'

const base = '/teams/sample/mexerica-home'
const triggerId = 'a'.repeat(24)
const op = { kind: 'routineNotice' as const, triggerId }
const path = `${base}/routine-notice/${triggerId}`
const destinationKey = 'b'.repeat(64)

test('maps the own-routine preference and code operations through the existing desktop bridge', () => {
  assert.deepEqual(routineNoticeRequest(base, op), { method: 'GET', path })
  assert.deepEqual(routineNoticeRequest(base, { ...op, action: 'code', destinationKey }), {
    method: 'POST',
    path: `${path}/code`,
    body: { destinationKey },
  })
  assert.deepEqual(
    routineNoticeRequest(base, { ...op, action: 'set', destinationKey, code: '123456' }),
    {
      method: 'PUT',
      path,
      body: { destinationKey, code: '123456' },
    },
  )
  assert.deepEqual(
    routineNoticeRequest(base, { ...op, action: 'set', destinationKey: null, code: '' }),
    {
      method: 'PUT',
      path,
      body: { destinationKey: null },
    },
  )
})

test('refuses a path, address, or empty confirmation supplied by the renderer', () => {
  assert.throws(() => routineNoticeRequest(base, { ...op, triggerId: '../../users' }))
  assert.throws(() =>
    routineNoticeRequest(base, { ...op, action: 'code', destinationKey: 'someone@example.com' }),
  )
  assert.throws(() =>
    routineNoticeRequest(base, { ...op, action: 'set', destinationKey, code: '' }),
  )
})
