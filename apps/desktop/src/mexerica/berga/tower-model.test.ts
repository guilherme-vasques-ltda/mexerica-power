import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  EMPTY_FILTER,
  filtered,
  filteredRequests,
  grouped,
  isConcludedStep,
  liveStatus,
  mergePages,
  pausedStepCount,
  pendingDecisions,
  requestDisplayStatus,
  requestNeedsYou,
  stepProgress,
  tabCounts,
  towerRows,
  towerStatusOf,
  withRequestAttention,
} from './tower-model.ts'

import type { BergaRequest, TowerItem, TowerPage } from './contract.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const item = (sessionId: string, extra: Partial<TowerItem> = {}): TowerItem => ({
  sessionId,
  title: sessionId,
  source: 'task',
  status: 'working',
  updatedAt: '2026-12-11T10:00:00Z',
  owned: true,
  ...extra,
})

const page = (items: TowerItem[], nextCursor: string | null = null): TowerPage => ({
  items,
  nextCursor,
  requests: [],
  bots: [],
  proposals: [],
  asOf: '',
})

const request: BergaRequest = {
  id: 'r1',
  title: 'Contrato da Aurora',
  status: 'working',
  createdAt: '',
  originSessionId: 'origin',
  canStop: true,
  steps: [
    { sessionId: 'step-1', botId: 'inbox', title: 'Conferir contrato', status: 'done' },
    { botId: 'agenda', title: 'Separar horários', status: 'queued' },
  ],
}

test('pages merge once each and keep the last cursor', () => {
  const merged = mergePages([page([item('a'), item('b')], 'next'), page([item('b'), item('c')])])

  assert.deepEqual(
    merged?.items.map((row) => row.sessionId),
    ['a', 'b', 'c'],
  )
  assert.equal(merged?.nextCursor, null)
  assert.equal(mergePages([]), undefined)
})

test("a request's step sessions are not listed again on their own", () => {
  const rows = towerRows([item('step-1'), item('alone')], [request], new Map(), new Set())

  assert.deepEqual(
    rows.map((row) => row.sessionId),
    ['alone'],
  )
})

test('the Desktop corrects the state only with what it knows for sure', () => {
  const active = { state: 'active' } as RuntimeExecution
  const lost = { state: 'disconnected' } as RuntimeExecution
  const idle = { state: 'idle' } as RuntimeExecution

  assert.equal(liveStatus(item('a', { status: 'waiting' }), undefined, new Set(['a'])), 'attention')
  assert.equal(liveStatus(item('a', { status: 'waiting' }), active, new Set()), 'working')
  assert.equal(liveStatus(item('a'), lost, new Set()), 'unknown')
  // A quiet turn never reads as delivered: only the server says done.
  assert.equal(liveStatus(item('a'), idle, new Set()), 'working')
  assert.equal(liveStatus(item('a', { status: 'done' }), active, new Set()), 'done')
})

test('a question counts once, whether the server or the Inbox reports it', () => {
  const rows = towerRows(
    [item('a', { status: 'attention' }), item('b', { status: 'working' })],
    [],
    new Map(),
    new Set(['a', 'b']),
  )

  assert.equal(tabCounts(rows).needs, 2)
  assert.equal(tabCounts(rows).all, 2)
})

test('blocked, incomplete and handoff outcomes stay out of concluded progress', () => {
  const at = '2026-12-19T12:00:00Z'
  const outcome = (kind: 'done' | 'blocked' | 'incomplete' | 'handoff_needed') => ({
    kind,
    summary: 'Summary',
    evidence: 'Evidence',
    remaining: 'Next',
    at,
  })
  const withOutcomes: BergaRequest = {
    ...request,
    steps: [
      { sessionId: 'a', botId: 'b', title: 'Done', status: 'done', outcome: outcome('done') },
      {
        sessionId: 'b',
        botId: 'b',
        title: 'Blocked',
        status: 'blocked',
        outcome: outcome('blocked'),
      },
      {
        sessionId: 'c',
        botId: 'b',
        title: 'Incomplete',
        status: 'blocked',
        outcome: outcome('incomplete'),
      },
      {
        sessionId: 'd',
        botId: 'b',
        title: 'Handoff',
        status: 'blocked',
        outcome: outcome('handoff_needed'),
      },
      {
        sessionId: 'e',
        botId: 'b',
        title: 'Mismatch',
        status: 'done',
        outcome: outcome('incomplete'),
      },
    ],
  }

  assert.deepEqual(
    withOutcomes.steps.map((step) => isConcludedStep(step)),
    [true, false, false, false, false],
  )
  assert.deepEqual(stepProgress(withOutcomes), { done: 1, total: 5 })
  assert.deepEqual(stepProgress(request), { done: 1, total: 2 })
})

test('a failed request paused by outcomes needs the person; a real failure stays failed', () => {
  const outcome = {
    summary: 'Summary',
    evidence: 'Evidence',
    remaining: 'Next',
    at: '2026-12-19T12:00:00Z',
  }
  const paused: BergaRequest = {
    ...request,
    status: 'failed',
    steps: [
      { botId: 'b', title: 'Blocked', status: 'blocked', outcome: { ...outcome, kind: 'blocked' } },
      {
        botId: 'b',
        title: 'Incomplete',
        status: 'blocked',
        outcome: { ...outcome, kind: 'incomplete' },
      },
      {
        botId: 'b',
        title: 'Handoff',
        status: 'blocked',
        outcome: { ...outcome, kind: 'handoff_needed' },
      },
      { botId: 'b', title: 'Ready', status: 'ready', reasonCode: 'missing_outcome' },
      { botId: 'b', title: 'Done', status: 'done', outcome: { ...outcome, kind: 'done' } },
    ],
  }

  assert.equal(pausedStepCount(paused), 4)
  assert.equal(requestNeedsYou(paused), true)
  assert.equal(requestDisplayStatus(paused), 'attention')
  assert.equal(tabCounts([], [paused]).needs, 1)
  assert.equal(pendingDecisions({ ...page([]), requests: [paused] }), 1)

  const failedStep: BergaRequest = {
    ...paused,
    steps: [...paused.steps, { botId: 'b', title: 'Failed', status: 'failed' }],
  }
  const stoppedStep: BergaRequest = {
    ...paused,
    steps: [...paused.steps, { botId: 'b', title: 'Stopped', status: 'stopped' }],
  }
  const noPause: BergaRequest = {
    ...paused,
    steps: [{ botId: 'b', title: 'Done', status: 'done' }],
  }

  assert.equal(requestNeedsYou(failedStep), false)
  assert.equal(requestDisplayStatus(failedStep), 'failed')
  assert.equal(requestNeedsYou(stoppedStep), false)
  assert.equal(requestDisplayStatus(stoppedStep), 'failed')
  assert.equal(requestNeedsYou(noPause), false)
  assert.equal(requestDisplayStatus(noPause), 'failed')
})

test('search ignores accents and filters by executor, origin and tab', () => {
  const rows = towerRows(
    [
      item('a', { title: 'Conferir renovação', botId: 'fin', source: 'bot' }),
      item('b', { title: 'Pauta', botId: 'agenda', status: 'done' }),
    ],
    [],
    new Map(),
    new Set(),
  )

  assert.deepEqual(
    filtered(rows, { ...EMPTY_FILTER, query: 'renovacao' }).map((row) => row.sessionId),
    ['a'],
  )
  assert.deepEqual(
    filtered(rows, { ...EMPTY_FILTER, botId: 'agenda' }).map((row) => row.sessionId),
    ['b'],
  )
  assert.equal(filtered(rows, { ...EMPTY_FILTER, source: 'request' }).length, 0)
  assert.deepEqual(
    grouped(rows, 'done').map((group) => group.status),
    ['done'],
  )
  assert.equal(filteredRequests([request], { ...EMPTY_FILTER, query: 'horarios' }).length, 1)
  assert.equal(filteredRequests([request], { ...EMPTY_FILTER, source: 'task' }).length, 0)
})

test("a request's free-form state maps to the tower's", () => {
  assert.equal(towerStatusOf('running'), 'working')
  assert.equal(towerStatusOf('blocked'), 'blocked')
  assert.equal(towerStatusOf('whatever'), 'unknown')
})

test('live approvals put grouped requests and loose Tasks in Needs you once each', () => {
  const wait: RuntimeExecution = {
    state: 'active',
    requests: [{ kind: 'agent-permission', ref: 'tool', waitId: 'w', createdAt: 1 }],
  }
  const runs = new Map([
    ['step-1', wait],
    ['loose', wait],
  ])
  const first = request.steps[0]

  assert.ok(first)
  const input = {
    ...page([item('step-1'), item('loose')]),
    requests: [{ ...request, steps: [{ ...first, status: 'working' }] }],
  }
  const current = withRequestAttention(input, runs, new Set())

  assert.ok(current)

  assert.equal(current.requests[0]?.steps[0]?.status, 'attention')
  assert.equal(current.requests[0]?.status, 'attention')
  const rows = towerRows(current.items, current.requests, runs, new Set())

  assert.equal(rows[0]?.live, 'attention')
  assert.equal(rows[0]?.inbox, false)
  assert.deepEqual(tabCounts(rows, current.requests), {
    all: 2,
    needs: 2,
    blocked: 0,
    active: 0,
    done: 0,
  })
  assert.equal(withRequestAttention(input, new Map(), new Set())?.requests[0]?.status, 'working')
  assert.equal(
    withRequestAttention(input, new Map(), new Set(['step-1']))?.requests[0]?.status,
    'attention',
  )
  assert.equal(
    liveStatus(item('q', { status: 'attention' }), { state: 'active' }, new Set()),
    'attention',
  )
})

test('what waits on the person counts proposals, requests and Tasks that need them, once each', () => {
  const asking = { ...request, id: 'r2', status: 'attention' }
  const base = page([
    item('step-1', { status: 'attention' }),
    item('alone', { status: 'attention' }),
    item('busy', { status: 'working' }),
    item('ready', { status: 'ready' }),
  ])

  assert.equal(pendingDecisions(undefined), 0)
  assert.equal(pendingDecisions(base), 2)
  assert.equal(
    pendingDecisions({
      ...base,
      requests: [request, asking],
      proposals: [{ id: 'p1', name: 'Agenda', role: 'Schedules', createdAt: '' }],
    }),
    // alone, the attention request, the proposal; step-1 shows under its request.
    3,
  )
})
