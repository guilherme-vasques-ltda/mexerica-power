import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasUnplaced, turnsOfReply } from './turnMatch.ts'

import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen.ts'

const turn = (checkpointId: string, turnKey: string, startedAt = 0): UndoTurn => ({
  checkpointId,
  turnKey,
  startedAt,
  endedAt: startedAt + 5_000,
  created: 1,
  modified: 0,
  deleted: 0,
  more: 0,
  undone: false,
})

const ids = (turns: UndoTurn[]) => turns.map((item) => item.checkpointId)

test('a follow-up sent a few seconds after a round does not take its card', () => {
  const messages = [
    { id: 'u1', role: 'user' as const },
    { id: 'a1', role: 'assistant' as const },
    { id: 'u2', role: 'user' as const },
    { id: 'a2', role: 'assistant' as const },
  ]
  const replies = new Map([
    ['k1', 'a1'],
    ['k2', 'a2'],
  ])
  const turns = [turn('r1', 'k1', 100_005), turn('r2', 'k2', 100_030)]
  const replyOf = (round: UndoTurn) => replies.get(round.turnKey)

  assert.deepEqual(ids(turnsOfReply(messages, 'a1', turns, replyOf)), ['r1'])
  assert.deepEqual(ids(turnsOfReply(messages, 'a2', turns, replyOf)), ['r2'])
  assert.equal(hasUnplaced(messages, turns, replyOf), false)
})

test('the card goes under the last reply of the turn, never on a person’s message', () => {
  const messages = [
    { id: 'u1', role: 'user' as const },
    { id: 'a1', role: 'assistant' as const },
    { id: 'a2', role: 'assistant' as const },
  ]
  const replyOf = (round: UndoTurn) => (round.turnKey === 'k1' ? 'a1' : undefined)
  const turns = [turn('r1', 'k1')]

  assert.deepEqual(ids(turnsOfReply(messages, 'a2', turns, replyOf)), ['r1'])
  assert.deepEqual(turnsOfReply(messages, 'a1', turns, replyOf), [])
  assert.deepEqual(turnsOfReply(messages, 'u1', turns, replyOf), [])
  assert.deepEqual(turnsOfReply(messages, 'nope', turns, replyOf), [])
})

test('a round whose turn was not seen ending gets no card, whatever its time', () => {
  const messages = [
    { id: 'u1', role: 'user' as const },
    { id: 'a1', role: 'assistant' as const },
  ]
  const turns = [turn('r1', 'k1', 0)]
  const replyOf = () => undefined

  assert.deepEqual(turnsOfReply(messages, 'a1', turns, replyOf), [])
  assert.equal(hasUnplaced(messages, turns, replyOf), true)
})

test('a reply that two rounds name takes neither: both stay on the page', () => {
  const messages = [
    { id: 'u1', role: 'user' as const },
    { id: 'a1', role: 'assistant' as const },
    { id: 'u2', role: 'user' as const },
    { id: 'a2', role: 'assistant' as const },
  ]
  const turns = [turn('r1', 'k1'), turn('r2', 'k2')]
  const replyOf = () => 'a2'

  assert.deepEqual(turnsOfReply(messages, 'a2', turns, replyOf), [])
  assert.deepEqual(turnsOfReply(messages, 'a1', turns, replyOf), [])
  assert.equal(hasUnplaced(messages, turns, replyOf), true)
})
