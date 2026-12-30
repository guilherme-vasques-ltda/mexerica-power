import assert from 'node:assert/strict'
import { test } from 'node:test'

import { requestActivity } from './request-activity.ts'
import { withRequestAttention } from './tower-model.ts'

import type { BergaRequest, TowerPage } from './contract.ts'

const request: BergaRequest = {
  id: 'request',
  title: 'Review campaign',
  status: 'running',
  canStop: true,
  createdAt: '',
  originSessionId: 'origin',
  steps: [
    { botId: 'text', title: 'Review the copy', status: 'running', sessionId: 'copy' },
    { botId: 'finance', title: 'Review the budget', status: 'working' },
    { botId: 'design', title: 'Choose a cover', status: 'waiting' },
    { botId: 'legal', title: 'Review the claims', status: 'starting' },
    { botId: 'design', title: 'Send the final campaign', status: 'pending', blockedBy: [0] },
    { botId: 'finance', title: 'Check costs', status: 'running', usageHeld: true },
    { botId: 'legal', title: 'Review copy', status: 'ready' },
    { botId: 'finance', title: 'List invoices', status: 'failed' },
    { botId: 'design', title: 'Find previous designs', status: 'done' },
  ],
}

test('lists in-progress and waiting counts side by side, excluding future or held steps', () => {
  assert.equal(requestActivity(request), '2 in progress · 1 awaiting a response')
})

test('an open question moves only its own step from in progress to waiting', () => {
  const page: TowerPage = {
    items: [],
    requests: [request],
    bots: [],
    proposals: [],
    asOf: '',
    nextCursor: null,
  }
  const waiting = withRequestAttention(page, new Map(), new Set(['copy']))

  assert.ok(waiting)
  assert.equal(requestActivity(waiting.requests[0]), '1 in progress · 2 awaiting a response')
  assert.equal(requestActivity(request), '2 in progress · 1 awaiting a response')
})

test('an empty count or a closed request omits step activity', () => {
  assert.equal(requestActivity({ ...request, steps: request.steps.slice(3) }), '')
  assert.equal(requestActivity({ ...request, status: 'failed', canStop: false }), '')
  assert.equal(requestActivity({ ...request, steps: request.steps.slice(0, 1) }), '1 in progress')
})
