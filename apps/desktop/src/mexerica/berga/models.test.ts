import assert from 'node:assert/strict'
import { test } from 'node:test'

import { botPresence, isTeammateBot } from './bot-presence.ts'
import { minuteLabel, minuteOptions, sourceStateLabel } from './brief-model.ts'
import {
  anyStatusLabel,
  deliveryLabel,
  outcomeKindLabel,
  requestMeta,
  requestRowLabel,
  requestStatusLabel,
  shortTime,
  statusLabel,
  stepLabel,
  stepReason,
  stepTone,
  tabLabel,
} from './labels.ts'
import { draftOf, policyOf, routeCapabilities, runtimeName } from './route-model.ts'

import type { BergaRequest, RouteView } from './types.ts'

const view = (policy: RouteView['policy']): RouteView => ({
  botId: 'bot-1',
  revision: 3,
  policy,
  rule: '',
  runtimes: [],
  usage: { month: '2026-12', runs: 0, unmeasuredTurns: 0 },
  receipts: [],
})

test('policyOf writes only filled, valid fields and keeps what the editor does not show', () => {
  const previous = {
    models: ['a', 'b'],
    effort: 'high',
    capabilities: ['code'],
    model: 'old',
    maxRunsPerMonth: 5,
  }
  const draft = {
    ...draftOf(view(previous)),
    runtimeIds: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9'],
    model: '  sonnet  ',
    maxRuns: '2.5',
    maxCost: '0.001',
    summary: ` ${'x'.repeat(250)} `,
  }

  assert.deepEqual(policyOf(draft, previous), {
    models: ['a', 'b'],
    effort: 'high',
    capabilities: ['code'],
    runtimeIds: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'],
    model: 'sonnet',
    summary: 'x'.repeat(200),
  })
  assert.deepEqual(
    policyOf(
      {
        runtimeIds: [],
        model: ' ',
        maxRuns: '12',
        maxCost: '3.5',
        summary: '',
        capabilities: '',
      },
      null,
    ),
    { maxRunsPerMonth: 12, maxCostUsdPerMonth: 3.5 },
  )
  assert.deepEqual(
    policyOf(
      {
        runtimeIds: [],
        model: '',
        maxRuns: '0',
        maxCost: 'abc',
        summary: '',
        capabilities: '',
      },
      null,
    ),
    {},
  )
})

test('the owner can add, edit or clear specific delegation skills', () => {
  const previous = { capabilities: ['revisão de texto'] }
  const draft = draftOf(view(previous))

  assert.equal(draft.capabilities, 'revisão de texto')
  assert.deepEqual(
    policyOf(
      { ...draft, capabilities: ' conferência de números\n\nconferência de números ' },
      previous,
    ),
    { capabilities: ['conferência de números'] },
  )
  assert.deepEqual(policyOf({ ...draft, capabilities: '' }, previous), {})
  assert.equal(routeCapabilities('x'.repeat(41)), null)
  assert.equal(routeCapabilities(Array.from({ length: 13 }, (_, i) => String(i)).join('\n')), null)
})

test('draftOf shows a saved policy and leaves unset limits empty', () => {
  assert.deepEqual(draftOf(view({ model: 'm', maxCostUsdPerMonth: 2 })), {
    runtimeIds: [],
    model: 'm',
    maxRuns: '',
    maxCost: '2',
    summary: '',
    capabilities: '',
  })
  assert.equal(runtimeName({ label: '', runtimeId: 'rt-1' }), 'rt-1')
  assert.equal(runtimeName({ label: 'Mac', runtimeId: 'rt-1' }), 'Mac')
})

test('labels name every known state and keep an unknown one as written', () => {
  assert.equal(statusLabel('attention'), 'Needs you')
  assert.equal(statusLabel('unknown'), 'Status to confirm')
  assert.equal(anyStatusLabel('ready'), 'Ready for review')
  assert.equal(anyStatusLabel('canceled'), 'Stopped')
  assert.equal(anyStatusLabel('pending'), 'Queued')
  assert.equal(anyStatusLabel('paused_by_server'), 'paused_by_server')
  assert.equal(anyStatusLabel(''), 'Status to confirm')
  assert.equal(tabLabel('all'), 'All')
  assert.equal(tabLabel('done'), 'Delivered')
  assert.equal(deliveryLabel('dropped'), 'Report dropped')
  assert.equal(sourceStateLabel('off'), 'Off')
  assert.equal(sourceStateLabel('no_links'), 'Nothing linked')
})

test('step outcomes get clear labels and old requests fall back to the status', () => {
  assert.equal(outcomeKindLabel('done'), 'Completed')
  assert.equal(outcomeKindLabel('blocked'), 'Blocked')
  assert.equal(outcomeKindLabel('incomplete'), 'Incomplete')
  assert.equal(outcomeKindLabel('handoff_needed'), 'Needs handoff')
  const outcome = {
    summary: 'Checked',
    evidence: 'Source',
    remaining: 'Next',
    at: '2026-12-19T12:00:00Z',
  }

  assert.equal(stepLabel({ status: 'done', outcome: { ...outcome, kind: 'done' } }), 'Completed')
  assert.equal(
    stepLabel({ status: 'blocked', outcome: { ...outcome, kind: 'incomplete' } }),
    'Incomplete',
  )
  assert.equal(
    stepLabel({ status: 'blocked', outcome: { ...outcome, kind: 'handoff_needed' } }),
    'Needs handoff',
  )
  assert.equal(stepLabel({ status: 'blocked' }), 'Blocked')
  assert.equal(stepLabel({ status: 'ready' }), 'Ready for review')
  assert.equal(stepReason({ reasonCode: 'missing_outcome' }), 'It finished without evidence.')
  assert.equal(
    stepTone({ status: 'blocked', outcome: { ...outcome, kind: 'done' } }),
    'text-status-success',
  )
  assert.equal(
    stepTone({ status: 'blocked', outcome: { ...outcome, kind: 'blocked' } }),
    'text-status-danger',
  )
  assert.equal(
    stepTone({ status: 'blocked', outcome: { ...outcome, kind: 'incomplete' } }),
    'text-status-warning',
  )
  assert.equal(
    stepTone({ status: 'blocked', outcome: { ...outcome, kind: 'handoff_needed' } }),
    'text-status-attention',
  )
  assert.equal(stepTone({ status: 'ready' }), 'text-status-warning')
})

test('a failed request paused by outcomes says needs you and counts what waits', () => {
  const outcome = { summary: 'S', evidence: 'E', remaining: 'N', at: '2026-12-19T12:00:00Z' }
  const base = {
    id: 'r1',
    title: 'Contrato',
    status: 'failed',
    createdAt: '',
    originSessionId: 'origin',
    canStop: true,
  }
  const request = (steps: BergaRequest['steps']): BergaRequest => ({ ...base, steps })
  const paused: BergaRequest['steps'] = [
    { botId: 'b', title: 'A', status: 'blocked', outcome: { ...outcome, kind: 'incomplete' } },
    { botId: 'b', title: 'B', status: 'ready', reasonCode: 'missing_outcome' },
  ]
  const firstPaused = paused[0]

  assert.ok(firstPaused)
  assert.equal(requestStatusLabel(request(paused)), 'Needs you')
  assert.equal(requestStatusLabel(request([firstPaused])), 'Needs you')
  assert.equal(
    requestStatusLabel(request([...paused, { botId: 'b', title: 'F', status: 'failed' }])),
    'Failed',
  )
  assert.equal(requestRowLabel(request(paused)), 'Needs you')
  assert.equal(requestRowLabel(request([firstPaused])), 'Needs you')
  assert.equal(
    requestRowLabel(request([...paused, { botId: 'b', title: 'F', status: 'failed' }])),
    'Failed',
  )
  assert.equal(requestMeta(request(paused)), '0 of 2 completed · 2 wait for you')
  assert.equal(requestMeta(request([firstPaused])), '0 of 1 completed · 1 waits for you')
})

test('requestMeta shows completed and waiting steps with correct plural and creation time', () => {
  const outcome = { summary: 'S', evidence: 'E', remaining: 'N', at: '2026-12-19T12:00:00Z' }
  const now = new Date('2026-12-19T12:00:00')
  const createdAt = '2026-12-19T12:34:00'
  const request = (steps: BergaRequest['steps']): BergaRequest => ({
    id: 'r1',
    title: 'Contrato',
    status: 'running',
    createdAt,
    originSessionId: 'origin',
    canStop: true,
    steps,
  })
  const done: BergaRequest['steps'][number] = {
    botId: 'b',
    title: 'A',
    status: 'done',
    outcome: { ...outcome, kind: 'done' },
  }
  const paused: BergaRequest['steps'][number] = {
    botId: 'b',
    title: 'B',
    status: 'blocked',
    outcome: { ...outcome, kind: 'incomplete' },
  }
  const ready: BergaRequest['steps'][number] = {
    botId: 'b',
    title: 'C',
    status: 'ready',
  }

  assert.equal(
    requestMeta(request([done, paused, ready]), now),
    `1 of 3 completed · 2 wait for you · Created at ${shortTime(createdAt, now)}`,
  )
  assert.equal(
    requestMeta(request([done, paused]), now),
    `1 of 2 completed · 1 waits for you · Created at ${shortTime(createdAt, now)}`,
  )
  assert.equal(
    requestMeta(request([done]), now),
    `1 of 1 completed · Created at ${shortTime(createdAt, now)}`,
  )
  assert.equal(
    requestMeta(request([done, done]), now),
    `2 of 2 completed · Created at ${shortTime(createdAt, now)}`,
  )
  assert.equal(requestMeta({ ...request([]), createdAt: '' }), '')
})

test('shortTime is empty for a missing or broken time', () => {
  const now = new Date('2026-12-11T12:00:00')

  assert.equal(shortTime(undefined, now), '')
  assert.equal(shortTime('not a date', now), '')
  assert.match(shortTime('2026-12-11T09:05:00', now), /9|09/u)
  assert.notEqual(shortTime('2026-11-02T09:05:00', now), shortTime('2026-12-11T09:05:00', now))
})

test('quiet-hour minutes read as clock times, with an off-grid saved minute kept in order', () => {
  assert.equal(minuteLabel(0), '00:00')
  assert.equal(minuteLabel(1439), '23:59')
  const options = minuteOptions(605)

  assert.equal(options.length, 49)
  assert.deepEqual(
    options.slice(20, 23).map((option) => option.label),
    ['10:00', '10:05', '10:30'],
  )
})

test('a Bot is busy, free for work or unavailable; a teammate’s Bot is marked as such', () => {
  assert.deepEqual(botPresence({ ready: false, busy: true }), {
    label: 'Unavailable',
    tone: 'danger',
  })
  assert.deepEqual(botPresence({ ready: true, busy: true }), { label: 'Busy', tone: 'warning' })
  assert.deepEqual(botPresence({ ready: true, busy: false }), {
    label: 'Available for work',
    tone: 'running',
  })
  assert.equal(isTeammateBot({ access: 'group', owned: true }), true)
  assert.equal(isTeammateBot({ access: 'delegate', owned: false }), true)
  assert.equal(isTeammateBot({ access: 'delegate', owned: true }), false)
})
