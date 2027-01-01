import assert from 'node:assert/strict'
import { test } from 'node:test'

import { entryView } from './entry-view.ts'
import { towerSections } from './sections.ts'

import type { BergaRequest, TowerStatus } from '../contract.ts'
import type { TowerRow } from '../tower-model.ts'

const now = new Date(2026, 11, 31, 15, 0)
const today = new Date(2026, 11, 31, 9, 0).toISOString()
const earlier = new Date(2026, 11, 30, 23, 0).toISOString()

const row = (sessionId: string, live: TowerStatus, updatedAt = today): TowerRow => ({
  sessionId,
  title: sessionId,
  source: 'task',
  status: live,
  live,
  updatedAt,
  owned: true,
})

const request = (id: string, status: string, steps: string[], extra = {}): BergaRequest => ({
  id,
  title: id,
  status,
  createdAt: today,
  originSessionId: 'origin',
  canStop: true,
  steps: steps.map((step, index) => ({
    botId: `bot-${String(index)}`,
    title: `step ${String(index)}`,
    status: step,
  })),
  ...extra,
})

const names = new Map([['bot-0', 'E-mail']])
const keys = (entries: { key: string }[]) => entries.map((entry) => entry.key)

test('work goes to its section, newest first', () => {
  const rows = [
    row('asks', 'attention'),
    row('works', 'working', earlier),
    row('waits', 'waiting'),
    row('blocked', 'blocked'),
    row('failed', 'failed'),
    row('unknown', 'unknown'),
    row('ready', 'ready'),
    row('done', 'done'),
  ]
  const paused = request('paused', 'running', ['running'], {
    pause: { state: 'paused', pendingCount: 1 },
  })
  const sections = towerSections(rows, [paused], now)

  assert.deepEqual(keys(sections.waiting), ['asks'])
  assert.deepEqual(keys(sections.progress), ['waits', 'works'])
  assert.deepEqual(keys(sections.stopped), ['blocked', 'failed', 'unknown', 'request:paused'])
  assert.deepEqual(keys(sections.ready), ['ready', 'done'])
})

test('only what ended today is ready today, by the last outcome of a request', () => {
  const old = { ...request('old', 'done', ['done']), createdAt: earlier }
  const finished = {
    ...request('finished', 'done', ['done']),
    createdAt: earlier,
  }

  finished.steps[0].outcome = { kind: 'done', summary: '', evidence: '', remaining: '', at: today }
  const sections = towerSections([row('yesterday', 'done', earlier)], [old, finished], now)

  assert.deepEqual(keys(sections.ready), ['request:finished'])
})

test('the percentage comes from a request’s steps, never from a single job', () => {
  const half = request('half', 'running', ['done', 'running'])
  const view = entryView({ key: 'half', at: today, request: half }, names)

  assert.equal(view.progress, '50%')
  assert.equal(view.who, 'E-mail and 1 more')
  assert.equal(
    entryView({ key: 'one', at: today, row: row('one', 'working') }, names).progress,
    'In progress',
  )
  assert.equal(
    entryView({ key: 'none', at: today, request: request('none', 'running', []) }, names).progress,
    'In progress',
  )
})

test('a failed request says why when a step knows', () => {
  const failed = request('failed', 'failed', ['failed'])

  failed.steps[0].reason = 'The mailbox refused the sign in.'
  assert.equal(
    entryView({ key: 'failed', at: today, request: failed }, names).why,
    'The mailbox refused the sign in.',
  )
})
