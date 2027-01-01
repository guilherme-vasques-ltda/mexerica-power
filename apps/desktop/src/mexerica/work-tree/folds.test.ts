import assert from 'node:assert/strict'
import { test } from 'node:test'

import { above, finishedId, gatherFinished, quietFolds } from './folds.ts'
import { byImportance, rowsOf, withBranch } from './tree.ts'

import type { PartStatus } from '../delegation-card/delegation.ts'
import type { WorkNode, WorkSubject } from './tree.ts'

type Branch = [id: string, state: PartStatus, below?: Branch[]]

/** Nodes as a screen builds them: parents first, siblings by importance. */
const nodesOf = (branches: Branch[], parentId?: string, depth = 1): WorkNode<WorkSubject>[] =>
  branches
    .map(([sessionId, state, kids = []]) => {
      const below = nodesOf(kids, sessionId, depth + 1)
      const node = { conversation: { sessionId, lastActiveAt: '' }, state, depth, parentId }

      return { node: withBranch<WorkNode<WorkSubject>>(node, below), below }
    })
    .sort((a, b) => byImportance(a.node, b.node))
    .flatMap(({ node, below }) => [node, ...below])

const none = { collapsed: new Set<string>() }
const shown = (nodes: WorkNode<WorkSubject>[], view: Parameters<typeof quietFolds>[1] = none) => {
  const quiet = gatherFinished(nodes)

  return rowsOf(quiet, () => true, quietFolds(quiet, view)).map((row) =>
    row.finished ? `${String(row.finished)} done` : row.conversation.sessionId,
  )
}

const shop = nodesOf([
  ['old', 'done'],
  [
    'launch',
    'done',
    [
      [
        'texts',
        'done',
        [
          ['sun', 'running'],
          ['shade', 'queued'],
        ],
      ],
      [
        'photos',
        'done',
        [
          ['cover', 'waiting'],
          ['cut', 'running'],
          ['copy', 'done'],
        ],
      ],
    ],
  ],
  [
    'freight',
    'running',
    [
      ['fix', 'failed'],
      ['told', 'done'],
    ],
  ],
])

test('only the way to what waits for the person or failed starts open', () => {
  assert.deepEqual(shown(shop), [
    'launch',
    'photos',
    'cover',
    'cut',
    '1 done',
    'texts',
    'freight',
    'fix',
    '1 done',
    '1 done',
  ])
})

test('what the person folds or opens wins over that', () => {
  assert.deepEqual(
    shown(shop, { collapsed: new Set(['launch']), expanded: new Set([finishedId('freight')]) }),
    ['launch', 'freight', 'fix', '1 done', 'told', '1 done'],
  )
})

test('a branch the person acted in stays open once nothing calls for them', () => {
  const answered = nodesOf([['launch', 'done', [['photos', 'done', [['cover', 'running']]]]]])

  assert.deepEqual(shown(answered), ['launch'])
  assert.deepEqual(above(answered, 'cover'), ['photos', 'launch'])
  assert.deepEqual(shown(answered, { ...none, expanded: new Set(above(answered, 'cover')) }), [
    'launch',
    'photos',
    'cover',
  ])
})

test('work that handed on something still open is not kept with the finished', () => {
  assert.deepEqual(
    shown(
      nodesOf([
        ['a', 'done', [['b', 'running']]],
        ['c', 'done', [['d', 'done']]],
      ]),
    ),
    ['a', '1 done'],
  )
})

test('a branch counts its ends, and itself when it asks, failed or is the last one running', () => {
  const ends = (state: PartStatus, ...kids: PartStatus[]) =>
    nodesOf([['a', state, kids.map((kid, i): Branch => [String(i), kid])]])[0].ends

  assert.deepEqual(ends('done', 'done', 'queued'), ['queued', 'done'])
  assert.deepEqual(ends('waiting', 'done'), ['waiting', 'done'])
  assert.deepEqual(ends('failed', 'running'), ['failed', 'running'])
  assert.deepEqual(ends('running', 'running'), ['running'])
  assert.deepEqual(ends('running', 'done'), ['running', 'done'])
})
