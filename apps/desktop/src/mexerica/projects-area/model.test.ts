// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  cardActionLabel,
  countStates,
  deliverySummarySession,
  externalRef,
  externalState,
  externalTask,
  groupTasks,
  nativeState,
  sinceLabel,
  waitingFor,
} from './model.ts'

import type { AreaTask } from './model.ts'

const task = (
  ref: string,
  state: AreaTask['state'],
  at = '2026-12-14T00:00:00.000Z',
): AreaTask => ({
  ref,
  title: ref,
  state,
  who: 'Codex',
  lastActivityAt: at,
  source: 'native',
})
const G1 = '11111111-1111-1111-1111-111111111111'
const G2 = '22222222-2222-2222-2222-222222222222'

test('a task here has one state: someone must act first, then errors, work, a stop, else done', () => {
  const none = { waiting: false, working: false, failed: false, interrupted: false }

  assert.equal(nativeState({ ...none, waiting: true, working: true, failed: true }), 'waiting')
  assert.equal(nativeState({ ...none, failed: true, working: true }), 'failed')
  assert.equal(nativeState({ ...none, working: true, interrupted: true }), 'working')
  assert.equal(nativeState({ ...none, interrupted: true }), 'stopped')
  assert.equal(nativeState(none), 'done')
})

test('a waiting task names what it waits for only when one kind is known', () => {
  const none = { question: false, 'sign-in': false, approval: false }

  assert.equal(waitingFor({ ...none, question: true }), 'question')
  assert.equal(waitingFor({ ...none, 'sign-in': true }), 'sign-in')
  assert.equal(waitingFor({ ...none, approval: true }), 'approval')
  assert.equal(waitingFor({ ...none, question: true, approval: true }), undefined)
  assert.equal(waitingFor(none), undefined)
})

test('the card action says what to do in the conversation; else the state decides', () => {
  const waiting = task('task:a', 'waiting')

  assert.equal(cardActionLabel({ ...waiting, waitingFor: 'question' }), 'Answer question')
  assert.equal(cardActionLabel({ ...waiting, waitingFor: 'sign-in' }), 'Sign in')
  assert.equal(cardActionLabel({ ...waiting, waitingFor: 'approval' }), 'Review approval')
  assert.equal(cardActionLabel(waiting), 'Reply')
  assert.equal(
    cardActionLabel({ ...waiting, source: 'capy', waitingFor: 'question' }),
    'Reply',
    'Capy stays generic',
  )
  assert.equal(cardActionLabel({ ...task('task:b', 'working'), waitingFor: 'question' }), 'View')
  assert.equal(cardActionLabel(task('task:c', 'done')), 'View result')
  assert.equal(cardActionLabel(task('task:d', 'stopped')), 'View')
  assert.equal(cardActionLabel(task('task:e', 'failed')), 'Review')
})

test('a Capy conversation waits for the person only when it asks; idle is not called done', () => {
  assert.equal(externalState({ status: 'idle', needsYou: true }), 'waiting')
  assert.equal(externalState({ status: 'waiting', needsYou: false }), 'working')
  assert.equal(externalState({ status: 'working', needsYou: false }), 'working')
  assert.equal(externalState({ status: 'failed', needsYou: false }), 'failed')
  assert.equal(externalState({ status: 'idle', needsYou: false }), 'stopped')
  const row = externalTask('c-1', {
    id: 'thread_1',
    title: '',
    status: 'working',
    needsYou: false,
    lastActivityAt: null,
    captain: 'Mexerica Powers',
  })

  assert.equal(row.ref, externalRef('c-1', 'thread_1'))
  assert.equal(row.who, 'Mexerica Powers')
  assert.equal(row.title, 'Untitled task')
})

test('groups keep their order, a task sits in one place, the rest is Loose, urgent first', () => {
  const tasks = [
    task('task:a', 'done'),
    task('task:b', 'waiting'),
    task('task:c', 'working'),
    task('task:d', 'done'),
  ]
  const views = groupTasks(tasks, {
    groups: [
      { id: G2, name: 'Second', order: 2 },
      { id: G1, name: 'First', order: 1 },
    ],
    placements: [
      { ref: 'task:a', groupId: G1 },
      { ref: 'task:b', groupId: G1 },
      { ref: 'task:c', groupId: G2 },
      { ref: 'task:gone', groupId: G2 },
    ],
  })

  assert.deepEqual(
    views.map((view) => [view.id, view.tasks.map((t) => t.ref)]),
    [
      [G2, ['task:c']],
      [G1, ['task:b', 'task:a']],
      [null, ['task:d']],
    ],
  )
  assert.deepEqual(countStates(tasks), { waiting: 1, working: 1, done: 2, stopped: 0, failed: 0 })
})

test('a placement in a group that no longer exists falls back to Loose', () => {
  const [loose] = groupTasks([task('task:a', 'done')], {
    groups: [],
    placements: [{ ref: 'task:a', groupId: G1 }],
  })

  assert.deepEqual(
    loose?.tasks.map((t) => t.ref),
    ['task:a'],
  )
})

test('how long ago, and nothing when the time is unknown', () => {
  const now = Date.parse('2026-12-14T10:00:00.000Z')

  assert.equal(sinceLabel(null, now), '')
  assert.equal(sinceLabel('not a date', now), '')
  assert.equal(sinceLabel('2026-12-14T09:59:50.000Z', now), 'now')
  assert.equal(sinceLabel('2026-12-14T09:57:00.000Z', now), '3 min ago')
  assert.equal(sinceLabel('2026-12-14T08:00:00.000Z', now), '2 h ago')
  assert.equal(sinceLabel('2026-12-12T10:00:00.000Z', now), '2 d ago')
})

test('only a done native task in its project, not on the built-in AI, offers a delivery summary', () => {
  const done = task('task:a', 'done')
  const withSession = { ...done, sessionId: 's1', projectId: 'p1', agentRuntime: 'claude-code' }

  assert.equal(deliverySummarySession(withSession, 'p1'), 's1')
  assert.equal(
    deliverySummarySession({ ...withSession, agentRuntime: 'mexerica-engine' }, 'p1'),
    null,
    'the built-in AI has no project tools',
  )
  assert.equal(deliverySummarySession({ ...withSession, projectId: undefined }, 'p1'), null)
  assert.equal(deliverySummarySession({ ...withSession, projectId: 'p2' }, 'p1'), null)
  assert.equal(deliverySummarySession({ ...withSession, state: 'working' }, 'p1'), null)
  assert.equal(deliverySummarySession({ ...withSession, source: 'capy' }, 'p1'), null)
  assert.equal(deliverySummarySession({ ...withSession, sessionId: undefined }, 'p1'), null)
  assert.equal(
    deliverySummarySession({ ...withSession, agentRuntime: undefined }, 'p1'),
    null,
    'a conversation without a Bot runtime has no project tools',
  )
})
