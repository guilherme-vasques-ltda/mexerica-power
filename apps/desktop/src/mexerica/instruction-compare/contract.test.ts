import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  chooseComparison,
  listComparisonOffer,
  readComparison,
  resumeComparison,
  startComparison,
  stopComparison,
} from '../../../electron/mexerica/instruction-compare.ts'
import {
  parseComparison,
  parseComparisonOffer,
  readInstructionCompareOffer,
} from '../../../shared/mexerica/instruction-compare.ts'

const bot = { teamId: 'team/1', sessionId: 'bot/1' }
const base = '/agent/conversations/bot%2F1/comparisons'
const caseOffer = {
  id: 'c1',
  title: 'Late order',
  prompt: 'Where is it?',
  watch: 'Asks the number',
}

function server(answer: unknown) {
  const sent: unknown[][] = []

  return {
    sent,
    send: (async (...args: unknown[]) => {
      sent.push(args)

      return answer
    }) as never,
  }
}

test('only a server announcing version one offers the comparison', async () => {
  for (const features of [null, {}, { instructionCompare: true }, { instructionCompare: 2 }])
    assert.equal(await readInstructionCompareOffer(async () => features), false)
  assert.equal(
    await readInstructionCompareOffer(async () => {
      throw new Error('offline')
    }),
    false,
  )
  assert.equal(await readInstructionCompareOffer(async () => ({ instructionCompare: 1 })), true)
})

test('the offer carries both revisions and at least three approved cases', async () => {
  const { sent, send } = server({
    supported: true,
    beforeRevision: 1,
    afterRevision: 2,
    cases: [caseOffer, { ...caseOffer, id: 'c2' }, { ...caseOffer, id: 'c3' }, { id: 'bad' }],
  })

  assert.deepEqual(await listComparisonOffer(bot, send), {
    supported: true,
    beforeRevision: 1,
    afterRevision: 2,
    cases: [caseOffer, { ...caseOffer, id: 'c2' }, { ...caseOffer, id: 'c3' }],
  })
  assert.deepEqual(sent[0]?.slice(0, 2), ['GET', `${base}?teamId=team%2F1`])
  assert.equal(
    await listComparisonOffer(bot, async () => {
      throw Object.assign(new Error('missing'), { status: 404 })
    }),
    null,
  )
  await assert.rejects(listComparisonOffer(bot, server({ cases: 'no' }).send), /Unreadable/)
  await assert.rejects(
    listComparisonOffer(bot, async () => {
      throw Object.assign(new Error('offline'), { status: 0 })
    }),
    /offline/,
  )
})

test('before finished nothing tells the sides apart, and finished carries sides and totals', async () => {
  const running = {
    id: 'cmp',
    status: 'running',
    beforeRevision: 1,
    afterRevision: 2,
    progress: { done: 1, total: 6 },
    cases: [
      { ...caseOffer, answers: { a: 'one' }, newSide: 'a' },
      { ...caseOffer, id: 'c2', newSide: 'b' },
    ],
    totals: { new: 1, old: 0, tie: 0, same: 0 },
    createdAt: '2026-12-31T12:00:00.000Z',
  }

  assert.deepEqual(
    parseComparisonOffer({ supported: true, cases: [], comparison: running }).comparison,
    {
      id: 'cmp',
      status: 'running',
      beforeRevision: 1,
      afterRevision: 2,
      progress: { done: 1, total: 6 },
      cases: [caseOffer, { ...caseOffer, id: 'c2' }],
      createdAt: '2026-12-31T12:00:00.000Z',
    },
  )
  const choosing = {
    ...running,
    status: 'choosing',
    failure: 'strange',
    progress: { done: 6, total: 6 },
    cases: [
      {
        ...caseOffer,
        answers: { a: 'one', b: 'two' },
        same: true,
        newSide: 'a',
      },
      {
        ...caseOffer,
        id: 'c2',
        answers: { a: 'one', b: 'two' },
        choice: 'tie',
        newSide: 'b',
      },
    ],
    totals: { new: 1, old: 0, tie: 0, same: 0 },
  }

  assert.deepEqual(
    parseComparisonOffer({ supported: true, cases: [], comparison: choosing }).comparison,
    {
      id: 'cmp',
      status: 'choosing',
      beforeRevision: 1,
      afterRevision: 2,
      progress: { done: 6, total: 6 },
      cases: [
        { ...caseOffer, answers: { a: 'one', b: 'two' }, same: true },
        { ...caseOffer, id: 'c2', answers: { a: 'one', b: 'two' }, choice: 'tie' },
      ],
      createdAt: '2026-12-31T12:00:00.000Z',
    },
  )
  const finished = {
    ...choosing,
    status: 'finished',
    failure: undefined,
    totals: { new: 1, old: 0, tie: 0, same: 1 },
    cases: [
      { ...choosing.cases[0], answers: { a: 'same', b: 'same' }, same: true, newSide: 'a' },
      { ...choosing.cases[1], choice: 'a', newSide: 'a' },
    ],
  }

  assert.deepEqual(
    parseComparisonOffer({ supported: true, cases: [], comparison: finished }).comparison,
    {
      id: 'cmp',
      status: 'finished',
      beforeRevision: 1,
      afterRevision: 2,
      progress: { done: 6, total: 6 },
      cases: [
        { ...caseOffer, answers: { a: 'same', b: 'same' }, same: true, newSide: 'a' },
        { ...caseOffer, id: 'c2', answers: { a: 'one', b: 'two' }, choice: 'a', newSide: 'a' },
      ],
      totals: { new: 1, old: 0, tie: 0, same: 1 },
      createdAt: '2026-12-31T12:00:00.000Z',
    },
  )
  assert.throws(() => parseComparison({ ...finished, status: 'paused' }), /Unreadable/)
})

test('a start is sent once with the app id and both revisions', async () => {
  const item = {
    id: 'cmp',
    status: 'running',
    beforeRevision: 1,
    afterRevision: 2,
    progress: { done: 0, total: 6 },
    cases: [caseOffer, { ...caseOffer, id: 'c2' }, { ...caseOffer, id: 'c3' }],
    createdAt: '2026-12-31T12:00:00.000Z',
  }
  const { sent, send } = server({ item })

  assert.equal(
    (
      await startComparison(
        { ...bot, id: 'cmp', caseIds: ['c1', 'c2', 'c3'], beforeRevision: 1, afterRevision: 2 },
        send,
      )
    ).status,
    'running',
  )
  assert.deepEqual(sent[0]?.slice(0, 3), [
    'POST',
    base,
    {
      id: 'cmp',
      caseIds: ['c1', 'c2', 'c3'],
      beforeRevision: 1,
      afterRevision: 2,
      teamId: 'team/1',
    },
  ])
  assert.equal((sent[0]?.[3] as { retry: boolean }).retry, false)
})

test('read, stop, resume and choose go to their own paths with only what the server takes', async () => {
  const item = {
    id: 'cmp',
    status: 'stopped',
    beforeRevision: 1,
    afterRevision: 2,
    progress: { done: 2, total: 6 },
    cases: [caseOffer, { ...caseOffer, id: 'c2' }, { ...caseOffer, id: 'c3' }],
    createdAt: '2026-12-31T12:00:00.000Z',
  }
  const ref = { ...bot, id: 'cmp' }
  const read = server({ item })
  const stopped = server({ item })
  const resumed = server({ item })
  const chose = server({ item })

  assert.equal((await readComparison(ref, read.send)).id, 'cmp')
  await stopComparison(ref, stopped.send)
  await resumeComparison(ref, resumed.send)
  await chooseComparison({ ...ref, caseId: 'c2', choice: 'a' }, chose.send)
  assert.deepEqual(read.sent[0]?.slice(0, 2), ['GET', `${base}/cmp?teamId=team%2F1`])
  assert.deepEqual(stopped.sent[0]?.slice(0, 3), ['POST', `${base}/cmp/stop`, { teamId: 'team/1' }])
  assert.deepEqual(resumed.sent[0]?.slice(0, 3), [
    'POST',
    `${base}/cmp/resume`,
    { teamId: 'team/1' },
  ])
  assert.deepEqual(chose.sent[0]?.slice(0, 3), [
    'POST',
    `${base}/cmp/choices`,
    { caseId: 'c2', choice: 'a', teamId: 'team/1' },
  ])
  for (const { sent } of [stopped, resumed, chose])
    assert.equal((sent[0]?.[3] as { retry: boolean }).retry, false)
})
