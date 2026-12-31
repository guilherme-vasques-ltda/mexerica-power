import assert from 'node:assert/strict'
import test from 'node:test'

import { isLiftedCardPart, isPlainToolPart } from '../../components/agent/panel/toolRuns.ts'
import { isAlwaysVisiblePart } from '../activity-detail/filter.ts'

import { followedRequest, measuredCost, partStatusOf, readDelegation } from './delegation.ts'

import type { ToolPart } from '../../components/agent/panel/parts.ts'
import type { TowerPage } from '../berga/contract.ts'
import type { BergaStep } from '../berga/step-types.ts'

const step = (over: Partial<BergaStep> = {}): BergaStep => ({
  botId: 'lia',
  title: 'Add up the cost',
  status: 'running',
  ...over,
})
const answer = {
  id: 'r1',
  title: 'Compare movers (+1)',
  status: 'running',
  createdAt: '2026-12-31T12:00:00.000Z',
  originSessionId: 'berga',
  canStop: true,
  steps: [step({ title: 'Compare movers', status: 'done' }), step()],
}
const part = (over: Partial<ToolPart> = {}) =>
  ({
    type: 'tool',
    toolCallId: 'one',
    toolName: 'mcp__nuphos-tools__berga_delegate',
    state: 'output-available',
    input: {},
    output: { content: [{ type: 'text', text: JSON.stringify(answer) }] },
    ...over,
  }) as ToolPart
const handed = readDelegation(part())!
const page = (over: Partial<TowerPage>): TowerPage => ({
  items: [],
  nextCursor: null,
  requests: [],
  bots: [],
  proposals: [],
  asOf: '2026-12-31T13:00:00.000Z',
  ...over,
})

test('a handoff is a card under the answer, with each of its parts', () => {
  assert.equal(handed.title, 'Compare movers (+1)')
  assert.deepEqual(
    handed.steps.map((one) => one.title),
    ['Compare movers', 'Add up the cost'],
  )
  assert.ok(isLiftedCardPart(part()) && isAlwaysVisiblePart(part()) && !isPlainToolPart(part()))
})

test('a handoff still starting, one that failed and another server’s tool stay tool rows', () => {
  for (const other of [
    part({ state: 'input-available', output: undefined }),
    part({ state: 'output-error' }),
    part({ output: { content: [{ type: 'text', text: 'Ask Berga in a private turn.' }] } }),
    part({ toolName: 'mcp__other__berga_delegate' }),
  ]) {
    assert.equal(readDelegation(other), null)
    assert.ok(isPlainToolPart(other))
  }
})

test('each part says where it stands, and only what needs the person waits for them', () => {
  const outcome = (kind: 'done' | 'blocked' | 'incomplete') => ({
    kind,
    summary: '',
    evidence: '',
    remaining: '',
    at: '',
  })

  for (const [over, status] of [
    [{ status: 'pending' }, 'queued'],
    [{ status: 'starting' }, 'running'],
    [{ status: 'attention' }, 'waiting'],
    [{ status: 'waiting' }, 'paused'],
    [{ status: 'waiting', ceiling: { kind: 'spent', receipt: 'x' } }, 'waiting'],
    [{ usageHeld: true }, 'paused'],
    [{ status: 'done', outcome: outcome('done') }, 'done'],
    [{ status: 'done', outcome: outcome('incomplete') }, 'waiting'],
    [{ status: 'blocked', outcome: outcome('blocked') }, 'blocked'],
    [{ status: 'ready' }, 'review'],
    [{ status: 'skipped' }, 'skipped'],
    [{ status: 'something new' }, 'unconfirmed'],
  ] as [Partial<BergaStep>, string][])
    assert.equal(partStatusOf(step(over)), status)
})

test('the tower’s reading replaces the handoff’s own', () => {
  const live = { ...handed, steps: [step({ status: 'done' }), step({ status: 'failed' })] }

  assert.equal(followedRequest(handed, page({ requests: [live] })), live)
  assert.equal(followedRequest(handed, undefined), handed)
  assert.equal(followedRequest(handed, page({ asOf: '2026-12-31T11:59:00.000Z' })), handed)
})

test('a request the tower no longer lists is never shown as still running', () => {
  assert.deepEqual(followedRequest(handed, page({})).steps.map(partStatusOf), [
    'done',
    'unconfirmed',
  ])
})

test('the cost shows only when every part has a measured one', () => {
  const until = (costUsd?: number) =>
    step({
      until: { pullRequest: '', attempt: 1, maxAttempts: 3, maxCostUsd: 5, attempts: [], costUsd },
    })

  assert.equal(measuredCost({ ...handed, steps: [until(0.5), until(0.25)] }), 0.75)
  assert.equal(measuredCost({ ...handed, steps: [until(0.5), step()] }), undefined)
  assert.equal(measuredCost({ ...handed, steps: [until()] }), undefined)
})
