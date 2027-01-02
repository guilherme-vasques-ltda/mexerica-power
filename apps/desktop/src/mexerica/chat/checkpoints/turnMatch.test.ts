import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasUnplaced, turnsOfReply } from './turnMatch.ts'
import { TURN_PART, readTurnPart, turnKeyOf } from './turnPart.ts'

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
const key = (turnKey: string) => ({ type: TURN_PART, data: { turnKey } })
const text = { type: 'text', text: 'Done.' }
const said = (id: string, ...parts: unknown[]) => ({ id, role: 'user' as const, parts })
const reply = (id: string, ...parts: unknown[]) => ({ id, role: 'assistant' as const, parts })
const ids = (turns: UndoTurn[]) => turns.map((item) => item.checkpointId)

test('each reply takes the round whose key the server stored on it, whatever the times', () => {
  const messages = [said('u1'), reply('a1', text, key('k1')), said('u2'), reply('a2', key('k2'))]
  const turns = [turn('r1', 'k1', 100_005), turn('r2', 'k2', 100_030)]

  assert.deepEqual(ids(turnsOfReply(messages, 'a1', turns)), ['r1'])
  assert.deepEqual(ids(turnsOfReply(messages, 'a2', turns)), ['r2'])
  assert.equal(hasUnplaced(messages, turns), false)
})

test('in one block of replies, a reply looks only at its own key', () => {
  const messages = [said('u1'), reply('a1', key('k1')), reply('a2', text)]
  const turns = [turn('r1', 'k1')]

  assert.deepEqual(ids(turnsOfReply(messages, 'a1', turns)), ['r1'])
  assert.deepEqual(turnsOfReply(messages, 'a2', turns), [])
  assert.deepEqual(turnsOfReply(messages, 'u1', turns), [])
  assert.deepEqual(turnsOfReply(messages, 'nope', turns), [])
})

test('a reply with no key, as an older server stores it, gets no card: only the link', () => {
  const messages = [said('u1'), reply('a1', text)]
  const turns = [turn('r1', 'k1')]

  assert.deepEqual(turnsOfReply(messages, 'a1', turns), [])
  assert.equal(hasUnplaced(messages, turns), true)
})

test('a key on two messages, or on a person’s message, binds no round', () => {
  const turns = [turn('r1', 'k1')]
  const copied = [said('u1'), reply('a1', key('k1')), said('u2'), reply('a2', key('k1'))]
  const onPerson = [said('u1', key('k1')), reply('a1', text)]

  assert.deepEqual(turnsOfReply(copied, 'a1', turns), [])
  assert.deepEqual(turnsOfReply(copied, 'a2', turns), [])
  assert.equal(hasUnplaced(copied, turns), true)
  assert.deepEqual(turnsOfReply(onPerson, 'u1', turns), [])
  assert.deepEqual(turnsOfReply(onPerson, 'a1', turns), [])
})

test('a key two rounds share, or a reply shown twice, binds no round', () => {
  const messages = [said('u1'), reply('a1', key('k1'))]

  assert.deepEqual(turnsOfReply(messages, 'a1', [turn('r1', 'k1'), turn('r2', 'k1')]), [])
  assert.deepEqual(
    turnsOfReply([...messages, reply('a1', key('k1'))], 'a1', [turn('r1', 'k1')]),
    [],
  )
})

test('a reply with two keys, or a key not in the stored shape, binds no round', () => {
  const turns = [turn('r1', 'k1'), turn('r2', 'k2')]

  assert.deepEqual(turnsOfReply([reply('a1', key('k1'), key('k2'))], 'a1', turns), [])
  assert.equal(turnKeyOf(reply('a1', { type: TURN_PART, data: { turnKey: 7 } })), undefined)
  assert.equal(readTurnPart({ data: { turnKey: 'a b' } }), null)
  assert.deepEqual(readTurnPart({ data: { turnKey: 'k1', extra: true } }), key('k1'))
})

test('overlapping snapshots remain on the conversation page even after reloading', () => {
  const messages = [reply('a1', key('k1')), reply('a2', key('k2'))]
  const turns = [{ ...turn('r1', 'k1'), overlapped: true }, turn('r2', 'k2')]

  assert.deepEqual(turnsOfReply(messages, 'a1', structuredClone(turns)), [])
  assert.deepEqual(ids(turnsOfReply(messages, 'a2', turns)), ['r2'])
  assert.equal(hasUnplaced(messages, turns), true)
})
