import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  shownSubAgentsFilter,
  subAgentsFilterOptions,
} from '../../components/agent/summary/chatSummaryModel.ts'

import { enterWorkTreeTeam, readWorkTreeView, writeWorkTreeView } from './memory.ts'
import { MAX_TREE_DEPTH, buildWorkTree, visibleRows } from './tree.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const chat = (sessionId: string, parentSessionId?: string, at = '2026-12-01') =>
  ({
    sessionId,
    parentSessionId,
    title: sessionId,
    lastActiveAt: at,
    createdAt: at,
  }) as AgentConversation

const none = new Map<string, RuntimeExecution>()
const ids = (rows: { conversation: AgentConversation }[]) =>
  rows.map((row) => row.conversation.sessionId)
const open = new Set<string>()

const family = [
  chat('a', 'root'),
  chat('a1', 'a'),
  chat('a11', 'a1'),
  chat('a111', 'a11'),
  chat('b', 'root', '2026-12-02'),
]

test('the whole tree comes in order, with depth, newest sibling first', () => {
  const nodes = buildWorkTree('root', family, none)

  assert.deepEqual(ids(nodes), ['b', 'a', 'a1', 'a11', 'a111'])
  assert.deepEqual(
    nodes.map((node) => node.depth),
    [1, 1, 2, 3, 4],
  )
})

test('a cycle ends, and each conversation appears once', () => {
  const cyclic = [chat('a', 'root'), chat('root', 'a'), chat('b', 'a'), chat('a', 'b')]

  assert.deepEqual(ids(buildWorkTree('root', cyclic, none)), ['a', 'b'])
  assert.deepEqual(buildWorkTree('x', [chat('x', 'x'), chat('y', 'z'), chat('z', 'y')], none), [])
})

test('a row whose parent is not listed stays out, and so does a neighbouring work', () => {
  const rows = [
    chat('a', 'root'),
    chat('orphan', 'archived'),
    chat('under-orphan', 'orphan'),
    chat('neighbour', 'other-project'),
    chat('other-project'),
  ]

  assert.deepEqual(ids(buildWorkTree('root', rows, none)), ['a'])
})

test('a row listed twice is drawn once', () => {
  const rows = [chat('a', 'root'), chat('b', 'a')]

  assert.deepEqual(ids(buildWorkTree('root', [...rows, ...rows], none)), ['a', 'b'])
})

test('the tree stops ten levels down', () => {
  const chain = Array.from({ length: 15 }, (_, i) =>
    chat(`n${String(i + 1)}`, i === 0 ? 'root' : `n${String(i)}`),
  )
  const nodes = buildWorkTree('root', chain, none)

  assert.equal(nodes.length, MAX_TREE_DEPTH)
  assert.equal(nodes.at(-1)?.depth, 10)
})

test('a folded branch reports waiting for you over failed over running', () => {
  const states = new Map<string, RuntimeExecution>([
    ['a1', { state: 'active' }],
    ['a11', { state: 'idle', phase: 'failed' }],
  ])
  const inside = () => buildWorkTree('root', family, states)[1]?.inside

  assert.equal(inside(), 'failed')
  states.set('a111', {
    state: 'active',
    requests: [{ waitId: 'w', kind: 'agent-permission', ref: 'r', createdAt: 1 }],
  })
  assert.equal(inside(), 'waiting')
  states.clear()
  states.set('a111', { state: 'active' })
  assert.equal(inside(), 'running')
  const rows = visibleRows(buildWorkTree('root', family, states), 'all', new Set(['a']))

  assert.deepEqual(ids(rows), ['a', 'b'], 'a branch with work going on comes before a quiet one')
  assert.equal(rows[0]?.expanded, false)
  assert.equal(rows[0]?.hasChildren, true)
})

test('a filter keeps the branches above what it matches, and counts only those siblings', () => {
  const states = new Map<string, RuntimeExecution>([['a111', { state: 'active' }]])
  const nodes = buildWorkTree('root', family, states)
  const rows = visibleRows(nodes, 'active', open)

  assert.deepEqual(ids(rows), ['a', 'a1', 'a11', 'a111'])
  const done = buildWorkTree(
    'root',
    [
      chat('a', 'root'),
      { ...chat('b', 'root'), checkpoint: { status: 'done', summary: 's', updatedAt: 'x' } },
    ],
    none,
  )
  const finished = visibleRows(done, 'done', open)

  assert.deepEqual(ids(finished), ['b'])
  assert.deepEqual([finished[0]?.position, finished[0]?.setSize], [1, 1])
})

test('1,000 conversations are read quickly', () => {
  const many = Array.from({ length: 1000 }, (_, i) =>
    chat(`n${String(i)}`, i < 10 ? 'root' : `n${String(Math.floor(i / 10) - 1)}`),
  )
  const start = performance.now()
  const rows = visibleRows(buildWorkTree('root', many, none), 'all', open)
  const elapsed = performance.now() - start

  assert.equal(rows.length, 1000)
  console.log(`1,000 conversations: ${elapsed.toFixed(1)} ms`)
  assert.ok(elapsed < 250)
})

test('what was folded is kept per account, team and work, and dropped on a change of either', () => {
  const scope = { userId: 'u', teamId: 't', workId: 'w' }
  const view = { collapsed: new Set(['a']), extra: 100, scrollTop: 40 }
  const kept = () => readWorkTreeView(scope).scrollTop

  writeWorkTreeView(scope, view)
  assert.equal(kept(), 40)
  assert.equal(readWorkTreeView({ ...scope, workId: 'other' }).scrollTop, 0)
  assert.equal(readWorkTreeView({ ...scope, teamId: 'other' }).scrollTop, 0)
  assert.equal(kept(), 0)
  writeWorkTreeView(scope, view)
  assert.equal(readWorkTreeView({ ...scope, userId: 'other' }).scrollTop, 0)
  assert.equal(kept(), 0)
  writeWorkTreeView(scope, view)
  enterWorkTreeTeam('other')
  enterWorkTreeTeam('t')
  assert.equal(kept(), 0)
})

test('Active leaves out what nothing proves, and a saved filter never opens an empty list', () => {
  const record = (id: string, status: 'ready' | 'done') => ({
    ...chat(id, 'root'),
    taskReport: { status, at: '2026-12-01' },
  })
  const nodes = buildWorkTree(
    'root',
    [record('ready', 'ready'), record('done', 'done'), chat('silent', 'root')],
    none,
  )

  assert.deepEqual(ids(visibleRows(nodes, 'all', open)), ['ready', 'silent', 'done'])
  assert.deepEqual(ids(visibleRows(nodes, 'active', open)), ['ready'])
  assert.deepEqual(
    subAgentsFilterOptions(nodes).map((option) => [option.filter, option.count]),
    [
      ['all', 3],
      ['active', 1],
      ['done', 1],
    ],
  )
  const unproven = buildWorkTree('root', [chat('silent', 'root'), record('done', 'done')], none)
  const options = subAgentsFilterOptions(unproven)

  assert.equal(shownSubAgentsFilter('active', options), 'all')
  assert.deepEqual(
    options.map((option) => option.filter),
    ['all', 'done'],
  )
  assert.deepEqual(subAgentsFilterOptions(buildWorkTree('root', [chat('a', 'root')], none)), [])
})
