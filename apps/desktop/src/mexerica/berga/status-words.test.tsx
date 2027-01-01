import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { partStatusOf } from '../delegation-card/delegation'
import { PART_STATUSES } from '../delegation-card/partStatusView'

import { anyStatusLabel } from './labels'

test('the Control tower and the card call each state of a part by the same name', () => {
  for (const status of [
    'attention',
    'pending',
    'queued',
    'running',
    'working',
    'waiting',
    'ready',
    'done',
    'delivered',
    'completed',
    'blocked',
    'failed',
    'stopped',
    'cancelled',
    'skipped',
    'unknown',
  ]) {
    const card = PART_STATUSES[partStatusOf({ botId: 'a', title: 'A', status })].label()

    assert.equal(anyStatusLabel(status), card, status)
  }
})
