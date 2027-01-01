import assert from 'node:assert/strict'
import { test } from 'node:test'

import { timeline } from './timeline.ts'

import type { Activity } from './timeline.ts'

const ana = { id: 'a', name: 'Ana', avatarUrl: null }
const entry = (id: string, at: string, over: object) =>
  ({
    id,
    createdAt: at,
    actor: ana,
    fromState: null,
    toState: null,
    fromAssignee: null,
    toAssignee: null,
    fromPriority: null,
    toPriority: null,
    fromTitle: null,
    toTitle: null,
    fromDueDate: null,
    toDueDate: null,
    fromEstimate: null,
    toEstimate: null,
    fromCycle: null,
    toCycle: null,
    fromProject: null,
    toProject: null,
    addedLabels: null,
    removedLabels: null,
    ...over,
  }) as Activity['history'][number]
const comment = (id: string, at: string, parent: string | null, agent = false) => ({
  id,
  body: id,
  url: '',
  createdAt: at,
  updatedAt: at,
  parent: parent ? { id: parent } : null,
  user: ana,
  reactions: [],
  agent,
})
const activity = (over: Partial<Activity>): Activity => ({
  issue: { id: 'i', createdAt: '2026-01-01', creator: ana } as Activity['issue'],
  comments: [],
  history: [],
  tasks: [],
  more: false,
  ...over,
})

test('changes that follow each other from one person become one line; a comment parts them', () => {
  const list = timeline(
    activity({
      history: [
        entry('h1', '2026-01-02', { toPriority: 2, fromPriority: 0 }),
        entry('h2', '2026-01-04', { fromTitle: 'a', toTitle: 'b' }),
        entry('empty', '2026-01-05', {}),
      ],
      comments: [comment('c1', '2026-01-03', null), comment('r1', '2026-01-06', 'c1')],
    }),
    'all',
  )

  assert.deepEqual(
    list.map((each) =>
      each.kind === 'change' ? each.changes.map((change) => change.field) : each.kind,
    ),
    [['created', 'priority'], 'comment', ['title']],
  )
  assert.equal(list[1]?.kind === 'comment' && list[1].replies.length, 1)
})

test('the Agent filter keeps only what the server marked and what the Tasks did', () => {
  const task = {
    sessionId: 's',
    pulls: [{ key: 'p', title: '', url: '', state: 'open', linkedAt: '2026-01-03' }],
    report: { summary: 'ok', at: '2026-01-04' },
  } as unknown as Activity['tasks'][number]
  const list = timeline(
    activity({
      agentCreated: false,
      history: [entry('h', '2026-01-02', { toPriority: 1, fromPriority: 0 })],
      comments: [comment('mine', '2026-01-02', null), comment('auto', '2026-01-05', null, true)],
      tasks: [task],
    }),
    'agent',
  )

  assert.deepEqual(
    list.map((each) => each.kind),
    ['pull', 'result', 'comment'],
  )
})

test('the creation waits until the older history is read', () => {
  assert.deepEqual(timeline(activity({ more: true }), 'all'), [])
})
