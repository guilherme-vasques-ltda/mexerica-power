// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isStepResult } from '../../../../shared/mexerica/skyberga-result.ts'

import { isBarUpdate } from './host-wire.ts'
import { startingReport } from './step-left.ts'
import { jobOf, resultRecord, summarize } from './step-result.ts'
import { readWorkSteps } from './work-step.ts'

import type { StepReport, WorkReport } from './step-left.ts'

const grant = {
  userId: 'owner',
  deviceId: 'computer',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 5,
  mode: 'act' as const,
}
const request = { grant, turnId: 'turn', work: 'work', messageId: 'question' }
const steps = readWorkSteps([
  { action: 'open_app', app: 'Notes' },
  { action: 'type', role: 'AXTextArea', text: 'private draft' },
  { action: 'keys', keys: 'cmd+s', what: 'note', to: 'private destination' },
  {
    action: 'click',
    role: 'AXButton',
    label: 'Deliver',
    ends: 'send',
    what: 'message',
    to: 'desk',
  },
  { action: 'click', role: 'AXButton', label: 'Confirm', ends: 'send', what: 'form' },
  { action: 'click', role: 'AXButton', label: 'Remove', ends: 'delete' },
])!
const done = steps.map((_, index) => ({ index, ms: 30, status: 'done' as const }))
const report = (status: WorkReport['status'], over: StepReport[]): WorkReport => ({
  ...startingReport('work', steps),
  status,
  steps: over,
  left: [{ action: 'type', text: 'private draft' }],
  screen: { title: 'private page' } as WorkReport['screen'],
})
const envelope = { teamId: 'team', conversationId: 'chat', messageId: 'question', validUntil: 100 }

test('only a new sent item and a save count as proof; a changed screen is not a receipt', () => {
  const before = report('done', done)

  assert.deepEqual(summarize(steps, before), {
    status: 'finished',
    lines: [
      { action: 'open', outcome: 'changed' },
      { action: 'type', outcome: 'changed' },
      { action: 'note', outcome: 'uncertain' },
      { action: 'message', outcome: 'uncertain' },
      { action: 'submit', outcome: 'uncertain' },
      { action: 'delete', outcome: 'uncertain' },
    ],
  })
  const after = structuredClone(before)

  after.steps[2]!.saved = true
  after.steps[3]!.sentItem = true
  const result = summarize(steps, after)

  assert.deepEqual(result.lines.slice(2, 4), [
    { action: 'note', outcome: 'saved' },
    { action: 'message', outcome: 'sent' },
  ])
  assert.ok(isStepResult({ ...envelope, ...result }))
  assert.doesNotMatch(JSON.stringify(result), /private|desk|work|Notes|AXButton|Confirm|cmd\+s/)
  result.lines.length = 0
  assert.equal(summarize(steps, after).lines.length, steps.length)
})

test('work in progress does not say later steps were skipped', () => {
  assert.deepEqual(summarize(steps, report('running', [done[0]!])), {
    status: 'running',
    lines: [{ action: 'open', outcome: 'changed' }],
  })
  const partial = (status: WorkReport['status'], step: Partial<StepReport>) =>
    summarize(
      steps,
      report(status, [done[0]!, { ...done[1]!, status: 'unconfirmed' }, { ...done[2]!, ...step }]),
    ).lines.map((line) => line.outcome)

  for (const [status, step, outcome] of [
    ['uncertain', { status: 'failed', reason: 'already_handled' }, 'uncertain'],
    ['uncertain', { status: 'uncertain' }, 'uncertain'],
    ['uncertain', { status: 'failed', reason: 'unconfirmed' }, 'skipped'],
    ['failed', { status: 'failed', reason: 'not_found' }, 'skipped'],
    ['cancelled', { status: 'cancelled' }, 'cancelled'],
    ['cancelled', { status: 'cancelled', reason: 'notice_unavailable' }, 'noNotice'],
  ] as const) {
    assert.deepEqual(partial(status, step), [
      'changed',
      'uncertain',
      outcome,
      'skipped',
      'skipped',
      'skipped',
    ])
  }
  assert.deepEqual(summarize(steps, report('uncertain', [])).lines[0], {
    action: 'open',
    outcome: 'uncertain',
  })
})

test('the bar gets only what is sent, saved or deleted, and nothing left counts as done', () => {
  const outcomes = (now: WorkReport) => jobOf(steps, now)?.goals.map(({ outcome }) => outcome)

  assert.deepEqual(jobOf(steps, report('running', done.slice(0, 2))), {
    over: false,
    goals: ['note', 'message', 'submit', 'delete'].map((action) => ({
      action,
      outcome: 'waiting',
    })),
    yours: false,
  })
  assert.deepEqual(
    outcomes(report('running', [...done.slice(0, 2), { ...done[2]!, saved: true }])),
    ['saved', 'waiting', 'waiting', 'waiting'],
  )
  assert.deepEqual(outcomes(report('done', done)), Array(4).fill('uncertain'))
  const ended = (reason: StepReport['reason']) =>
    jobOf(steps, report('failed', [{ ...done[0]!, status: 'failed', reason }]))

  assert.deepEqual(
    ended('locked')?.goals.map(({ outcome }) => outcome),
    Array(4).fill('skipped'),
  )
  assert.equal(ended('locked')?.yours, true)
  assert.equal(ended('protected_app')?.yours, true)
  assert.equal(ended('approval_expired')?.yours, false)
  assert.equal(ended('target_changed')?.yours, false)
  assert.equal(jobOf(steps, { ...report('done', done), total: 1 }), null)
})

test('an uncertain ordinary click or keystroke stays in the notice but does not go to the bar', () => {
  for (const [action, plan] of [
    ['click', { action: 'click', role: 'AXButton', label: 'Expand' }],
    ['key', { action: 'keys', keys: 'tab' }],
  ] as const) {
    const work = readWorkSteps([plan])!
    const ending = {
      ...startingReport('work', work),
      status: 'uncertain',
      steps: [{ index: 0, ms: 30, status: 'uncertain' }],
    } satisfies WorkReport

    assert.deepEqual(summarize(work, ending).lines, [{ action, outcome: 'uncertain' }])
    assert.deepEqual(jobOf(work, ending)?.goals, [])
  }
})

test('a contradictory or incomplete record cannot turn into proof', () => {
  const unknown = { status: 'unknown', lines: [] }
  const complete = report('done', done)

  assert.deepEqual(summarize(steps, { ...complete, total: steps.length + 1 }), unknown)
  assert.deepEqual(summarize(steps, report('done', done.slice(0, 3))), unknown)
  assert.deepEqual(summarize(steps, report('done', done.toReversed())), unknown)
  const inconsistent = structuredClone(complete)

  Object.assign(inconsistent.steps[3]!, { sentItem: true, saved: true })
  assert.equal(summarize(steps, inconsistent).lines[3]?.outcome, 'uncertain')
})

test('the local record belongs to one job, message, turn, grant and uninterrupted generation', () => {
  const job = {
    ...request,
    id: request.work,
    receiptId: '00000000-0000-4000-8000-000000000001',
    steps,
    report: report('done', done),
    abort: new AbortController(),
  }

  assert.deepEqual(resultRecord(job, request)?.read(), summarize(steps, job.report))
  assert.equal(
    resultRecord(job, request)?.receiptId,
    jobOf(steps, job.report, job.receiptId)?.receiptId,
  )
  for (const field of ['userId', 'deviceId', 'conversationId', 'sessionId', 'generation', 'mode'])
    assert.equal(resultRecord(job, { ...request, grant: { ...grant, [field]: 'other' } }), null)
  for (const field of ['turnId', 'work', 'messageId'])
    assert.equal(resultRecord(job, { ...request, [field]: 'other' }), null)
  assert.equal(resultRecord({ ...job, messageId: undefined }, request), null)
  assert.equal(resultRecord({ ...job, report: { ...job.report, work: 'other' } }, request), null)
  assert.equal(resultRecord({ ...job, report: report('stopped', done) }, request), null)
  job.abort.abort()
  assert.equal(resultRecord(job, request), null)
})

test('the display wire accepts only closed, consistent categories and at most twenty steps', () => {
  const line = { action: 'save', outcome: 'saved' }
  const valid = { ...envelope, status: 'finished', lines: [line] }

  assert.ok(isStepResult(valid))
  assert.ok(isStepResult(null))
  assert.ok(isStepResult({ ...valid, lines: Array(20).fill(line) }))
  assert.ok(isStepResult({ ...valid, status: 'unknown', lines: [] }))
  const receiptId = '00000000-0000-4000-8000-000000000001'

  assert.ok(isStepResult({ ...valid, receiptId }))
  assert.equal(isStepResult({ ...valid, receiptId, status: 'unknown', lines: [] }), false)
  for (const patch of [
    { lines: [] },
    { lines: Array(21).fill(line) },
    { lines: Array(1) },
    { lines: [{ ...line, text: 'draft' }] },
    { lines: [{ ...line, outcome: 'sent' }] },
    { lines: [{ ...line, outcome: 'changed' }] },
    { lines: [{ ...line, action: 'retry' }] },
    { screen: {} },
    { work: 'job' },
    { receiptId: 'job' },
    { status: 'unknown' },
    { messageId: '' },
    { left: [] },
  ])
    assert.equal(isStepResult({ ...valid, ...patch }), false)
})

test('the bar accepts a valid local receipt or an older job without one', () => {
  const bar = {
    step: null,
    needs: null,
    hold: false,
    missed: false,
    notch: null,
    home: false,
    ending: null,
    halt: 'running',
    live: null,
    hearsStop: false,
  }
  const receiptId = '00000000-0000-4000-8000-000000000001'

  assert.ok(isBarUpdate({ ...bar, job: jobOf(steps, report('done', done)) }))
  assert.ok(isBarUpdate({ ...bar, job: jobOf(steps, report('done', done), receiptId) }))
  assert.equal(isBarUpdate({ ...bar, job: jobOf(steps, report('done', done), 'job') }), false)
})
