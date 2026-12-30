import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseCallReceipts } from './call-receipts.ts'

test('call receipts reject invalid states, dates and results before rendering', () => {
  const row = {
    id: 'request',
    callId: 'call',
    preview: 'Check stock',
    at: '2030-01-15T14:28:00.000Z',
    state: 'result',
    answer: '8 boxes',
  }

  assert.deepEqual(parseCallReceipts({ requests: [row] }), [row])
  assert.throws(() => parseCallReceipts({ requests: [{ ...row, state: 'toString' }] }))
  assert.throws(() => parseCallReceipts({ requests: [{ ...row, at: '2030-02-30T14:28Z' }] }))
  assert.throws(() => parseCallReceipts({ requests: [{ ...row, answer: null }] }))
})
