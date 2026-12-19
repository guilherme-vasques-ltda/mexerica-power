import assert from 'node:assert/strict'
import test from 'node:test'

import {
  BLIND_PICK_CRITERIA,
  BLIND_PICK_LIMITS,
  emptyBlindPickChecks,
  parseBlindPickList,
  parseBlindPickView,
} from './contract.ts'

const openRaw = {
  id: 'bp-1',
  sourceSessionId: 'root-1',
  status: 'open',
  revision: 1,
  promptSummary: 'Q4 board deck',
  criteria: [...BLIND_PICK_CRITERIA],
  antiLengthBias: true,
  createdAt: '2026-12-19T12:00:00.000Z',
  options: [
    { optionId: 'A', text: 'First blinded text', sessionId: 'leaked-id', label: 'Leaked Model' },
    { optionId: 'B', text: 'Second blinded text', sessionId: 'leaked-id-2', label: 'Other Model' },
  ],
  winnerSessionId: 'should-not-carry',
}

const revealedRaw = {
  id: 'bp-2',
  sourceSessionId: 'root-1',
  status: 'picked',
  revision: 2,
  promptSummary: 'Q4 board deck',
  criteria: [...BLIND_PICK_CRITERIA],
  antiLengthBias: true,
  createdAt: '2026-12-19T12:00:00.000Z',
  choice: 'B',
  checks: {
    complete: true,
    format: true,
    grounded: true,
    numbers: true,
    ready: true,
    clean: false,
  },
  note: 'Cleaner reconciliation',
  revealedAt: '2026-12-19T12:05:00.000Z',
  winnerSessionId: 'sess-b',
  options: [
    { optionId: 'A', text: 'Draft A', sessionId: 'sess-a', label: 'Task Alpha' },
    { optionId: 'B', text: 'Draft B', sessionId: 'sess-b', label: 'Task Beta' },
  ],
}

test('parseBlindPickView parses open view and strips any hidden session or label fields', () => {
  const view = parseBlindPickView(openRaw)

  assert.ok(view)
  assert.equal(view.status, 'open')
  assert.equal(view.antiLengthBias, true)
  assert.deepEqual(view.criteria, [...BLIND_PICK_CRITERIA])
  assert.equal(BLIND_PICK_LIMITS.candidateText, 20_000)

  const serialized = JSON.stringify(view)

  assert.equal(serialized.includes('leaked-id'), false)
  assert.equal(serialized.includes('Leaked Model'), false)
  assert.equal(serialized.includes('should-not-carry'), false)
  assert.deepEqual(Object.keys(view.options[0]), ['optionId', 'text'])
  assert.deepEqual(Object.keys(view.options[1]), ['optionId', 'text'])
})

test('parseBlindPickView parses revealed view with origins, winner, checks, and note', () => {
  const view = parseBlindPickView(revealedRaw)

  assert.ok(view)
  assert.equal(view.status, 'picked')
  if (view.status === 'open') throw new Error('Expected revealed view')
  assert.equal(view.choice, 'B')
  assert.equal(view.winnerSessionId, 'sess-b')
  assert.equal(view.note, 'Cleaner reconciliation')
  assert.equal(view.options[0].label, 'Task Alpha')
  assert.equal(view.options[1].sessionId, 'sess-b')
})

test('parseBlindPickView rejects malformed or incomplete payloads safely', () => {
  assert.equal(parseBlindPickView(null), null)
  assert.equal(parseBlindPickView({}), null)
  assert.equal(parseBlindPickView({ ...openRaw, antiLengthBias: false }), null)
  assert.equal(
    parseBlindPickView({
      ...openRaw,
      options: [
        { optionId: 'A', text: 'One' },
        { optionId: 'A', text: 'Duplicate id' },
      ],
    }),
    null,
  )
  assert.equal(
    parseBlindPickView({
      ...revealedRaw,
      checks: { complete: true },
    }),
    null,
  )
  assert.equal(
    parseBlindPickView({
      ...revealedRaw,
      options: [
        { optionId: 'A', text: 'Missing origin' },
        { optionId: 'B', text: 'Missing origin 2' },
      ],
    }),
    null,
  )
})

test('parseBlindPickList skips malformed entries and keeps valid ones', () => {
  const list = parseBlindPickList({ items: [openRaw, { bad: true }, revealedRaw] })

  assert.equal(list.length, 2)
  assert.equal(list[0].id, 'bp-1')
  assert.equal(list[1].id, 'bp-2')
  assert.deepEqual(parseBlindPickList('invalid'), [])
  assert.deepEqual(emptyBlindPickChecks(), {
    complete: false,
    format: false,
    grounded: false,
    numbers: false,
    ready: false,
    clean: false,
  })
})
