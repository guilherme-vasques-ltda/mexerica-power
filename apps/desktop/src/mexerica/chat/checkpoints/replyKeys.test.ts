import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasUnplaced, turnsOfReply } from './turnMatch.ts'

import type { UndoTurn } from '../../../../shared/mexerica/turn-undo-screen.ts'

const saved = new Map<string, string>([['mexerica.turnUndo.replies', '[["k1","a2"],["k2","a2"]]']])

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  },
})

const { bindTurnReplies, noteTurnReply, repliesOf } = await import('./replyKeys.ts')

const round = (checkpointId: string, turnKey: string): UndoTurn => ({
  checkpointId,
  turnKey,
  startedAt: 0,
  endedAt: 5_000,
  created: 1,
  modified: 0,
  deleted: 0,
  more: 0,
  undone: false,
})

const messages = [
  { id: 'u1', role: 'user' as const },
  { id: 'a1', role: 'assistant' as const },
  { id: 'u2', role: 'user' as const },
  { id: 'a2', role: 'assistant' as const },
]
const victim = [round('round-victim-1', 'k1'), round('round-victim-2', 'k2')]
const undoOf = (sessionId: string, replyId: string, turns = victim) =>
  turnsOfReply(messages, replyId, turns, repliesOf(sessionId)).map((turn) => turn.checkpointId)

test('turn ends sent again with a reply’s id leave each Undo with its own round', () => {
  noteTurnReply('poc', 'k1', 'a1')
  noteTurnReply('poc', 'k2', 'a2')
  bindTurnReplies('poc', victim)
  assert.deepEqual(undoOf('poc', 'a2'), ['round-victim-2'])

  noteTurnReply('poc', 'k1', 'a2')
  noteTurnReply('poc', 'k2', 'a2')
  bindTurnReplies('poc', victim)

  assert.deepEqual(undoOf('poc', 'a2'), ['round-victim-2'])
  assert.deepEqual(undoOf('poc', 'a1'), ['round-victim-1'])
})

test('the same pairs before the rounds are read change nothing either: the first pair wins', () => {
  noteTurnReply('early', 'k1', 'a1')
  noteTurnReply('early', 'k2', 'a2')
  noteTurnReply('early', 'k1', 'a2')
  noteTurnReply('early', 'k2', 'a2')
  bindTurnReplies('early', victim)

  assert.deepEqual(undoOf('early', 'a2'), ['round-victim-2'])
  assert.deepEqual(undoOf('early', 'a1'), ['round-victim-1'])
})

test('a reply takes one round: a round whose end this app missed never joins it', () => {
  noteTurnReply('missed', 'k2', 'a2')
  bindTurnReplies('missed', victim)
  noteTurnReply('missed', 'k1', 'a2')
  bindTurnReplies('missed', victim)

  assert.deepEqual(undoOf('missed', 'a2'), ['round-victim-2'])
  assert.deepEqual(undoOf('missed', 'a1'), [])
  assert.equal(hasUnplaced(messages, victim, repliesOf('missed')), true)
})

test('a pair of another conversation binds nothing in this one', () => {
  noteTurnReply('elsewhere', 'k1', 'a1')
  noteTurnReply('elsewhere', 'k2', 'a2')
  bindTurnReplies('here', victim)

  assert.deepEqual(undoOf('here', 'a1'), [])
  assert.deepEqual(undoOf('here', 'a2'), [])
})

test('only a round this account keeps binds, and another account’s round never takes its reply', () => {
  noteTurnReply('shared', 'k1', 'a1')
  bindTurnReplies('shared', [])
  assert.deepEqual(undoOf('shared', 'a1', []), [])

  const mine = [round('round-mine', 'k1')]
  const theirs = [round('round-theirs', 'k1')]

  bindTurnReplies('shared', mine)
  assert.deepEqual(undoOf('shared', 'a1', mine), ['round-mine'])

  noteTurnReply('shared', 'k1', 'a1')
  bindTurnReplies('shared', theirs)
  assert.deepEqual(undoOf('shared', 'a1', theirs), [])
})

test('two rounds with one key bind neither: both stay on the page', () => {
  const twins = [round('twin-1', 'k1'), round('twin-2', 'k1')]

  noteTurnReply('twins', 'k1', 'a1')
  bindTurnReplies('twins', twins)

  assert.deepEqual(undoOf('twins', 'a1', twins), [])
  assert.equal(hasUnplaced(messages, twins, repliesOf('twins')), true)
})

test('kept per conversation and round, so the old pairs of keys alone are never read', () => {
  const stored = JSON.parse(saved.get('mexerica.turnUndo.replies') ?? '[]') as string[][]

  assert.ok(stored.length > 0)
  assert.ok(stored.every((entry) => entry.length === 3))
  assert.deepEqual(
    stored.find(([session]) => session === 'poc'),
    ['poc', 'round-victim-1', 'a1'],
  )
})
