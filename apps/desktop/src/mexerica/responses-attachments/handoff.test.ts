import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { parseCoverage } from './coverage.ts'
import {
  armResponsesAttachments,
  COVERAGE_FRAME,
  disarmResponsesAttachments,
  dismissResponsesCoverage,
  noteResponsesCoverage,
  receiptTurn,
  responsesCoverageOf,
  subscribeResponsesCoverage,
  takeResponsesAttachments,
} from './handoff.ts'

const meta = { version: 1, receipt: 'r-1', turnId: 't-1' } as const
const names = { a: 'contrato.pdf' }
const paths = ['/x/contrato.pdf', '/x/nota.txt']
const frame = (data: unknown) => ({ type: COVERAGE_FRAME, data })
const whole = { kind: 'pdf', firstPage: 1, lastPage: 12, pageCount: 12 } as const

beforeEach(() => {
  disarmResponsesAttachments()
  dismissResponsesCoverage('conv-1')
})

test('handoff: a turn with the receipt sends no file paths; without it, every path stays', () => {
  assert.deepEqual(receiptTurn('conv-1', paths), { fields: {}, receipt: false, sentPaths: paths })
  armResponsesAttachments('conv-1', paths, meta, names)
  assert.deepEqual(receiptTurn('conv-1', paths), {
    fields: { responsesAttachments: meta },
    receipt: true,
    sentPaths: [],
  })
  assert.deepEqual(receiptTurn('conv-1', paths).sentPaths, paths)
})

test('handoff: the receipt goes once, only to the same conversation and files', () => {
  armResponsesAttachments('conv-1', paths, meta, names)
  assert.deepEqual(takeResponsesAttachments('conv-2', paths), {})
  assert.deepEqual(takeResponsesAttachments('conv-1', ['/x/contrato.pdf']), {})
  assert.deepEqual(takeResponsesAttachments(undefined, paths), {})
  assert.deepEqual(takeResponsesAttachments('conv-1', [...paths].reverse()), {
    responsesAttachments: meta,
  })
  assert.deepEqual(takeResponsesAttachments('conv-1', paths), {})
})

test('handoff: a send that never reached the turn leaves nothing behind', () => {
  armResponsesAttachments('conv-1', paths, meta, names)
  disarmResponsesAttachments()
  assert.deepEqual(takeResponsesAttachments('conv-1', paths), {})
})

test('coverage frame: kept out of the transcript and shown with the names that were sent', () => {
  let changes = 0
  const stop = subscribeResponsesCoverage(() => changes++)

  armResponsesAttachments('conv-1', paths, meta, names)
  takeResponsesAttachments('conv-1', paths)
  assert.equal(noteResponsesCoverage('conv-1', { type: 'text-delta', delta: 'x' }), false)
  assert.equal(noteResponsesCoverage('conv-1', frame({ version: 2, coverage: [] })), true)
  assert.equal(responsesCoverageOf('conv-1'), null)
  const coverage = [{ id: 'a', submitted: whole, status: 'unknown', evidence: [] }]

  assert.equal(noteResponsesCoverage('conv-1', frame({ version: 1, coverage })), true)
  assert.deepEqual(responsesCoverageOf('conv-1'), { coverage, names })
  assert.equal(responsesCoverageOf('conv-2'), null)
  armResponsesAttachments('conv-1', paths, meta, names)
  takeResponsesAttachments('conv-1', paths)
  assert.equal(responsesCoverageOf('conv-1'), null, 'a new confirmed send clears the old card')
  noteResponsesCoverage('conv-1', frame({ version: 1, coverage }))
  dismissResponsesCoverage('conv-1')
  assert.equal(responsesCoverageOf('conv-1'), null)
  assert.equal(changes, 4)
  stop()
})

test('coverage: only citations inside what was sent, partial when part was left out', () => {
  const coverage = parseCoverage([
    {
      id: 'a',
      submitted: { kind: 'pdf', firstPage: 3, lastPage: 7, pageCount: 40 },
      status: 'unknown',
      evidence: [
        { kind: 'pdf', page: 4, excerpt: '  Cláusula 5 trata do prazo.  ' },
        { kind: 'pdf', page: 9, excerpt: 'fora do trecho' },
        { kind: 'audio', startMs: 0, endMs: 1, excerpt: 'tipo errado' },
      ],
    },
    {
      id: 'b',
      submitted: { kind: 'audio', startMs: 0, endMs: 60_000, durationMs: 60_000 },
      status: 'done',
      evidence: 'x',
    },
    { id: 'c', submitted: { kind: 'pdf', firstPage: 0, lastPage: 1, pageCount: 1 } },
  ])

  assert.deepEqual(coverage, [
    {
      id: 'a',
      submitted: { kind: 'pdf', firstPage: 3, lastPage: 7, pageCount: 40 },
      status: 'partial',
      evidence: [{ kind: 'pdf', page: 4, excerpt: 'Cláusula 5 trata do prazo.' }],
    },
    {
      id: 'b',
      submitted: { kind: 'audio', startMs: 0, endMs: 60_000, durationMs: 60_000 },
      status: 'unknown',
      evidence: [],
    },
  ])
  assert.deepEqual(parseCoverage('nope'), [])
})
