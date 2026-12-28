import assert from 'node:assert/strict'
import { test } from 'node:test'

import { keepUnchanged } from './keepUnchanged.ts'

import type { Message } from '../../components/agent/panel/model.ts'

const reply = (id: string, text: string): Message => ({
  id,
  role: 'assistant',
  createdAt: 1,
  parts: [{ type: 'text', text }],
})

test('a message read again unchanged stays the same object', () => {
  const shown = [reply('a', 'one'), reply('b', 'two')]
  const kept = keepUnchanged(shown, [reply('a', 'one'), reply('b', 'two')])

  assert.equal(kept[0], shown[0])
  assert.equal(kept[1], shown[1])
})

test('the stored version wins wherever it differs', () => {
  const shown = [reply('a', 'one'), { ...reply('b', 'partial'), stoppedByUser: true }]
  const stored = [reply('a', 'one'), reply('b', 'whole'), reply('c', 'new')]

  assert.deepEqual(keepUnchanged(shown, stored), stored)
  assert.equal('stoppedByUser' in keepUnchanged(shown, stored)[1]!, false)
})

test('order and membership are the stored ones', () => {
  const shown = [reply('a', 'one'), reply('b', 'two'), reply('c', 'three')]
  const kept = keepUnchanged(shown, [reply('c', 'three'), reply('a', 'one')])

  assert.deepEqual(
    kept.map(({ id }) => id),
    ['c', 'a'],
  )
  assert.equal(kept[0], shown[2])
})
