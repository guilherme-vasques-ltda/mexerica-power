import assert from 'node:assert/strict'
import test from 'node:test'

import { initiativeMarkOf, readBotInitiative, readInitiativeTest } from './bot-initiative.ts'

/** As `presentInitiative` in apps/backend/src/mexerica/bot-initiative/routes.ts writes it. */
const answer = {
  version: 1,
  available: true,
  enabled: true,
  quietStart: 1320,
  quietEnd: 480,
  timeZone: 'America/Sao_Paulo',
  turnedOffAt: null,
  limits: { perBot: 4, perPerson: 6, asksPerBot: 4, ignored: 3 },
  decisions: [
    { at: '2026-12-23T18:00:00.000Z', result: 'spoke', kind: 'waiting', reason: 'Parado.' },
    { at: '2026-12-23T17:00:00.000Z', result: 'failed', kind: 'waiting', reason: null },
  ],
}

test('the choice, its limits and its latest decisions are read', () => {
  const read = readBotInitiative(answer)

  assert.equal(read.enabled, true)
  assert.equal(read.limits.perPerson, 6)
  assert.deepEqual(
    read.decisions.map(({ result, reason }) => [result, reason]),
    [
      ['spoke', 'Parado.'],
      ['failed', null],
    ],
  )
})

test('an account being deleted is said; a server that does not say is read as before', () => {
  assert.equal(readBotInitiative(answer).deletionPending, false)
  assert.equal(readBotInitiative({ ...answer, deletionPending: true }).deletionPending, true)
})

test('a decision a newer server invented is left out; the rest stays', () => {
  const decisions = [{ ...answer.decisions[0], result: 'sang' }, answer.decisions[1]]

  assert.equal(readBotInitiative({ ...answer, decisions }).decisions.length, 1)
})

test('an answer that cannot be read fails, never reads as off', () => {
  for (const broken of [null, {}, { ...answer, enabled: 'yes' }, { ...answer, limits: null }])
    assert.throws(() => readBotInitiative(broken))
})

test('a test says what it would do, or fails', () => {
  assert.deepEqual(readInitiativeTest({ version: 1, result: 'nothing' }), { result: 'nothing' })
  assert.deepEqual(readInitiativeTest({ result: 'speak', reason: 'r', message: 'm' }), {
    result: 'speak',
    reason: 'r',
    message: 'm',
  })
  assert.throws(() => readInitiativeTest({ result: 'speak', reason: 'r' }))
  assert.throws(() => readInitiativeTest({ result: 'other', reason: 'r' }))
})

test("only a Bot's own post says why it came", () => {
  const initiative = { reason: 'Parado.' }

  assert.deepEqual(initiativeMarkOf({ source: 'agent.thread', initiative }), { initiative })
  assert.deepEqual(initiativeMarkOf({ source: 'nuphos', initiative }), {})
  assert.deepEqual(initiativeMarkOf({ source: 'agent.thread', initiative: true }), {})
})
