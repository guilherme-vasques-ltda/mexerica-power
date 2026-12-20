import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CLOCK_SLACK_MS, turnsOfReply } from './turnMatch.ts'

import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen.ts'

const turn = (checkpointId: string, startedAt: number): UndoTurn => ({
  checkpointId,
  turnKey: checkpointId,
  startedAt,
  endedAt: startedAt + 5_000,
  created: 1,
  modified: 0,
  deleted: 0,
  more: 0,
  undone: false,
})

const messages = [
  { id: 'u1', role: 'user' as const, createdAt: 100_000 },
  { id: 'a1', role: 'assistant' as const, createdAt: 101_000 },
  { id: 'a2', role: 'assistant' as const, createdAt: 102_000 },
  { id: 'u2', role: 'user' as const, createdAt: 300_000 },
  { id: 'a3', role: 'assistant' as const, createdAt: 301_000 },
]

test('a round goes under the last reply to the message sent before it started', () => {
  const turns = [turn('r1', 100_500), turn('r2', 300_400)]

  assert.deepEqual(
    turnsOfReply(messages, 'a2', turns).map((t) => t.checkpointId),
    ['r1'],
  )
  assert.deepEqual(
    turnsOfReply(messages, 'a3', turns).map((t) => t.checkpointId),
    ['r2'],
  )
  assert.deepEqual(turnsOfReply(messages, 'a1', turns), [])
})

test('a computer clock a little behind the server still finds the round', () => {
  const turns = [turn('r2', 300_000 - CLOCK_SLACK_MS + 1)]

  assert.deepEqual(
    turnsOfReply(messages, 'a3', turns).map((t) => t.checkpointId),
    ['r2'],
  )
})

test('no card on a person’s message, an unknown one, or before anyone asked', () => {
  const turns = [turn('r0', 10_000), turn('r1', 100_500)]

  assert.deepEqual(turnsOfReply(messages, 'u1', turns), [])
  assert.deepEqual(turnsOfReply(messages, 'nope', turns), [])
  assert.deepEqual(
    turnsOfReply(messages, 'a2', turns).map((t) => t.checkpointId),
    ['r1'],
  )
  assert.deepEqual(turnsOfReply([{ id: 'a0', role: 'assistant' }], 'a0', turns), [])
})
