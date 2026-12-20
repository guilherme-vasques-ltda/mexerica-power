import { expect, test } from 'bun:test'

import { towerRow } from './tower'

import type { AgentConversation } from '@/lib/agent/db/shared'

const now = new Date()
const row: AgentConversation = {
  userId: 'me',
  teamId: 't',
  sessionId: 'task',
  title: 'Review',
  firstMessage: 'private',
  createdAt: now,
  lastActiveAt: now,
  messageCount: 1,
  parentSessionId: 'sub',
  runtimeLabel: 'Laptop',
}
const report = {
  id: 'id',
  status: 'done' as const,
  summary: 'checked',
  at: now,
  data: { confidential: true },
}
const question = {
  id: 'ask',
  category: 'approval' as const,
  question: 'Approve?',
  askedAt: now,
  status: 'open' as const,
}

test('missing activity is not completion. An active turn and an open question override an old report', () => {
  const visible = new Map()
  const done = { ...row, taskReport: report }

  expect(towerRow(row, visible, 'me', false).status).toBe('unknown')
  expect(towerRow(done, visible, 'me', false, 'delivered')).toMatchObject({
    status: 'done',
    reportDelivery: 'delivered',
  })
  expect(towerRow(done, visible, 'me', true).status).toBe('working')
  expect(towerRow({ ...done, inputRequests: [question] }, visible, 'me', true)).toMatchObject({
    status: 'attention',
    questionId: 'ask',
  })
  const snoozed = { ...question, snoozedUntil: new Date(Date.now() + 60_000) }

  expect(towerRow({ ...row, inputRequests: [snoozed] }, visible, 'me', false).status).toBe(
    'unknown',
  )
})

test('only visible parents count. A cycle terminates and a shared row exposes no private report or machine', () => {
  const sub = { ...row, sessionId: 'sub', parentSessionId: 'specialist' }
  const bot = { ...row, sessionId: 'specialist', avatar: '01', title: 'Inbox' }
  const visible = new Map<string, AgentConversation>([
    ['sub', sub],
    ['specialist', bot],
  ])

  expect(towerRow(row, visible, 'me', false)).toMatchObject({
    source: 'bot',
    botId: 'specialist',
    botName: 'Inbox',
  })
  const shared = towerRow(
    { ...row, inputRequests: [question], taskReport: report },
    new Map(),
    'viewer',
    false,
  )

  expect(shared).toEqual({
    sessionId: 'task',
    title: 'Review',
    owned: false,
    updatedAt: now.toISOString(),
    status: 'done',
    source: 'task',
  })
  visible.set('sub', { ...sub, parentSessionId: 'sub' })
  expect(towerRow(row, visible, 'me', false).botId).toBeUndefined()
})

const link = (n: number, extra: Record<string, unknown>) => ({
  id: `l${n}`,
  key: `k${n}`,
  provider: 'github' as const,
  integrationId: 'i',
  resourceId: String(n),
  title: 'PR',
  url: `https://example.test/pull/${n}`,
  state: 'open',
  number: n,
  linkedAt: now.toISOString(),
  ...extra,
})

test('the tower contract fields are optional: requester for every row, project and PRs only on owned rows', () => {
  const names = {
    people: new Map([
      ['me', { name: 'Ana', avatarUrl: 'https://example.test/a.png' }],
      ['viewer', { name: 'Bia' }],
    ]),
    projects: new Map([['p1', 'Site']]),
  }
  const linked = {
    ...row,
    parentSessionId: undefined,
    mexericaProjectId: 'p1',
    linkedResources: [
      link(1, { repository: 'org/app' }),
      link(2, { state: 'closed', mergedAt: now.toISOString() }),
      link(3, { state: 'closed' }),
      link(4, { kind: 'issue' }),
      { ...link(5, {}), provider: 'gitlab' as const },
    ],
  }

  expect(towerRow(linked, new Map(), 'me', false, undefined, names)).toMatchObject({
    requester: { userId: 'me', name: 'Ana', avatarUrl: 'https://example.test/a.png' },
    project: { id: 'p1', name: 'Site' },
    prs: [
      { number: 1, state: 'open', url: 'https://example.test/pull/1', repo: 'org/app' },
      { number: 2, state: 'merged', url: 'https://example.test/pull/2' },
      { number: 3, state: 'closed', url: 'https://example.test/pull/3' },
    ],
  })
  const shared = towerRow(linked, new Map(), 'viewer', false, undefined, names)

  expect(shared.requester).toEqual({
    userId: 'me',
    name: 'Ana',
    avatarUrl: 'https://example.test/a.png',
  })
  expect(shared).not.toHaveProperty('project')
  expect(shared).not.toHaveProperty('prs')
  // Without a source, no field and no empty placeholder: an older reader sees the same row.
  const bare = towerRow({ ...linked, linkedResources: [] }, new Map(), 'me', false)

  for (const field of ['requester', 'project', 'prs', 'code', 'meetings'])
    expect(bare).not.toHaveProperty(field)
})
