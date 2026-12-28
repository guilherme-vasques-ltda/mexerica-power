import assert from 'node:assert/strict'
import { test } from 'node:test'

import { latestFailedPart } from './turnRetry.ts'

import type { Message } from './model.ts'
import type { TurnInterruptedPart } from './parts.ts'

const asked = (text: string): Message => ({
  id: 'u',
  role: 'user',
  parts: [{ type: 'text', text }],
})
const failed = (reason: TurnInterruptedPart['reason']): Message => ({
  id: 'a',
  role: 'assistant',
  parts: [
    { type: 'text', text: 'partial' },
    { type: 'turn-interrupted', id: 'i', reason, message: 'boom', createdAt: '' },
  ],
})

test('a failed or timed-out latest turn offers to refresh on its own line', () => {
  for (const reason of ['error', 'timeout'] as const) {
    assert.equal(latestFailedPart([asked('fix it'), failed(reason)]), 'i')
  }
})

test('a stopped, finished or earlier turn offers nothing', () => {
  const answered: Message = { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'done' }] }

  assert.equal(latestFailedPart([asked('fix it'), failed('cancelled')]), undefined)
  assert.equal(latestFailedPart([asked('fix it'), answered]), undefined)
  assert.equal(latestFailedPart([asked('one'), failed('error'), asked('two'), answered]), undefined)
  assert.equal(latestFailedPart([asked('pending')]), undefined)
})
