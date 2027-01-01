import assert from 'node:assert/strict'
import { test } from 'node:test'

import { projectWork } from './projectWork.ts'

import type { AgentConversation } from '../../../api/agent-types.ts'
import type { AreaTask } from '../model.ts'

type Sample = Partial<AreaTask> & {
  id: string
  parent?: string
  conversation?: Partial<AgentConversation>
}

const lifecycle = (over: object) => ({
  settledAt: null,
  snoozedUntil: null,
  wokeReason: null,
  ...over,
})
const REPORT = { status: 'done', at: '2026-12-01T00:00:00.000Z' }
const reported = { taskReport: REPORT } as Partial<AgentConversation>

/** Each row as `depth id: status`, in the order it is read. */
function read(samples: Sample[]) {
  const tasks = samples.map(({ id, parent: _, conversation: __, ...task }): AreaTask => ({
    ref: `task:${id}`,
    title: id,
    state: 'done',
    who: 'Téo',
    lastActivityAt: null,
    source: 'native',
    sessionId: id,
    ...task,
  }))
  const conversations = samples.map(
    ({ id, parent, conversation }) =>
      ({
        sessionId: id,
        title: id,
        lastActiveAt: '',
        ...(parent && { parentSessionId: parent }),
        ...conversation,
      }) as AgentConversation,
  )

  return projectWork(tasks, conversations, new Map()).map(
    ({ conversation, depth, state }) => `${String(depth)} ${conversation.sessionId}: ${state}`,
  )
}

test('what a Trabalho started sits under it, and one whose parent is elsewhere at the top', () => {
  assert.deepEqual(
    read([
      { id: 'launch' },
      { id: 'photos', parent: 'launch', state: 'working' },
      { id: 'cover', parent: 'photos', state: 'waiting' },
      { id: 'asked', parent: 'the-project-agent' },
    ]),
    ['1 launch: done', '2 photos: running', '3 cover: waiting', '1 asked: review'],
  )
})

test('an answer that ended is to review until the person marks it done; a part is not', () => {
  assert.deepEqual(read([{ id: 'a', conversation: reported }]), ['1 a: review'])
  assert.deepEqual(read([{ id: 'a', lifecycle: lifecycle({ settledAt: 'x' }) }]), ['1 a: done'])
  assert.deepEqual(read([{ id: 'a' }, { id: 'b', parent: 'a', conversation: reported }]), [
    '1 a: review',
    '2 b: done',
  ])
  // With a part still going there is nothing to review yet.
  assert.deepEqual(read([{ id: 'a' }, { id: 'b', parent: 'a', state: 'working' }]), [
    '1 a: done',
    '2 b: running',
  ])
})

test('what the person put off waits, what they stopped is stopped, and a failure says so', () => {
  assert.deepEqual(
    read([
      { id: 'later', state: 'failed', lifecycle: lifecycle({ snoozedUntil: 'x' }) },
      { id: 'halted', state: 'stopped' },
      { id: 'broken', state: 'failed' },
    ]),
    ['1 broken: failed', '1 later: paused', '1 halted: stopped'],
  )
})

test('work kept in another service is listed by its own reference', () => {
  const [row] = projectWork(
    [
      {
        ref: 'capy:c:t',
        title: 'Test on a phone',
        state: 'working',
        who: 'Capy',
        lastActivityAt: '2026-12-01T00:00:00.000Z',
        source: 'capy',
      },
    ],
    [],
    new Map(),
  )

  assert.deepEqual(row?.conversation, {
    sessionId: 'capy:c:t',
    title: 'Test on a phone',
    lastActiveAt: '2026-12-01T00:00:00.000Z',
  })
  assert.equal(row?.state, 'running')
})

test('what the project’s own Agent does shows its name and face, and another Agent keeps its own', () => {
  const task = (sessionId: string, over: Partial<AreaTask> = {}): AreaTask => ({
    ref: `task:${sessionId}`,
    title: sessionId,
    state: 'done',
    who: 'Claude Code',
    lastActivityAt: null,
    source: 'native',
    sessionId,
    ...over,
  })
  const under = (sessionId: string, parentSessionId: string, agent?: string) =>
    ({
      sessionId,
      parentSessionId,
      lastActiveAt: '',
      ...(agent && { credentialSource: { sessionId: agent } }),
    }) as AgentConversation
  const rows = projectWork(
    [
      task('launch'),
      task('prices'),
      task('photos', { who: 'Téo', bot: { id: 'teo', avatar: 'designer' } }),
      task('plain'),
    ],
    [
      under('launch', 'own'),
      under('prices', 'launch', 'own'),
      under('photos', 'launch', 'teo'),
      under('plain', 'elsewhere'),
    ],
    new Map(),
    { sessionId: 'own', name: 'Aurora', avatar: 'vendoca' },
  )

  assert.deepEqual(
    Object.fromEntries(
      rows.map(({ conversation, face }) => [
        conversation.sessionId,
        [face?.id, face?.name, face?.avatar],
      ]),
    ),
    {
      launch: ['own', 'Aurora', 'vendoca'],
      prices: ['own', 'Aurora', 'vendoca'],
      photos: ['teo', 'Téo', 'designer'],
      plain: ['plain', 'Claude Code', undefined],
    },
  )
})

test('a Trabalho whose message waits for its turn is queued, unless it runs or asks', () => {
  const conversation = { queued: true }

  assert.deepEqual(read([{ id: 'a', conversation }]), ['1 a: queued'])
  assert.deepEqual(read([{ id: 'a', state: 'failed', conversation }]), ['1 a: queued'])
  assert.deepEqual(read([{ id: 'a', state: 'working', conversation }]), ['1 a: running'])
  assert.deepEqual(read([{ id: 'a', state: 'waiting', conversation }]), ['1 a: waiting'])
})
