import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const changes: unknown[] = []
const external: string[] = []

Object.assign(dom, {
  api: {
    appOpenExternal: (url: string) => {
      external.push(url)

      return Promise.resolve()
    },
  },
})
const answered: string[] = []
let enabled = true
let unloaded: { isFetching: boolean } | null = null

const row = (sessionId: string, live: string, minutes: number, extra = {}) => ({
  sessionId,
  title: `Task ${sessionId}`,
  botName: 'Inbox',
  botId: 'inbox',
  source: 'task',
  status: live,
  live,
  updatedAt: new Date(Date.UTC(2026, 11, 17, 12, 0) - minutes * 60000).toISOString(),
  owned: true,
  ...extra,
})
const done = Array.from({ length: 7 }, (_, i) => row(`d${String(i)}`, 'done', 100 + i))
const rows = [
  row('w1', 'working', 5, {
    model: 'Sonnet',
    requester: { userId: 'u2', name: 'Duda' },
    project: { id: 'p1', name: 'Site' },
    prs: [
      { number: 12, state: 'merged', url: 'https://github.com/o/r/pull/12', repo: 'o/r' },
      { number: 13, state: 'open', url: 'https://github.com/o/r/pull/13' },
    ],
  }),
  row('a1', 'attention', 3),
  row('f1', 'failed', 40),
  ...done,
]
const requests: Record<string, unknown>[] = []
const page = {
  items: rows,
  requests: [],
  bots: [
    { botId: 'inbox', name: 'Inbox', summary: '', ready: true, busy: false, capabilities: [] },
  ],
  proposals: [{ id: 'p1', name: 'Agenda', role: 'Calendar', createdAt: '' }],
  nextCursor: null,
  asOf: '',
}
const groups = ['attention', 'failed', 'working', 'done'].map((status) => ({
  status,
  rows: rows.filter((r) => r.live === status),
}))

const realQueries = await import('./queries')

mock.module('./queries', () => ({ ...realQueries, useBergaEnabled: () => enabled }))
mock.module('./useTower', () => ({
  useTower: () => ({
    tower: {
      isPending: false,
      hasNextPage: false,
      refetch: () => Promise.resolve(),
      ...unloaded,
    },
    page: unloaded ? undefined : page,
    rows,
    names: new Map(),
    counts: { all: 10, needs: 1, active: 1, blocked: 1, done: 7 },
    requests,
    groups,
    filter: { tab: 'all', query: '', botId: '', source: '' },
    setFilter: () => {},
    change: (next: unknown) => changes.push(next),
    answerInInbox: (r: { sessionId: string }) => answered.push(r.sessionId),
  }),
}))
mock.module('./TowerOverview', () => ({
  TowerOverview: () => createElement('div', { 'data-overview': '' }),
  ProposalCard: ({ proposal }: { proposal: { name: string } }) =>
    createElement('li', { 'data-proposal': proposal.name }, proposal.name),
}))

const { TowerFeed, FEED_GROUP_LIMIT } = await import('./TowerFeed')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  requests.length = 0
  changes.length = 0
  answered.length = 0
  external.length = 0
  enabled = true
  unloaded = null
  dom.document.body.innerHTML = ''
})

async function render(expanded = false) {
  const opened: string[] = []
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(TowerFeed, {
        teamId: 'team',
        userId: 'u1',
        expanded,
        onOpenConversation: (id: string) => opened.push(id),
        onOpenInbox: () => {},
      }),
    ),
  )
  const q = (selector: string) => [...dom.document.querySelectorAll(selector)]

  return { opened, q, unmount: () => act(() => root.unmount()) }
}

const click = (node: unknown) => act(async () => (node as HTMLElement).click())

test('what needs the person comes first, with pending decisions, then the other states in order', async () => {
  const view = await render()
  const order = view.q('[data-feed-group]').map((node) => node.getAttribute('data-feed-group'))

  assert.deepEqual(order, ['attention', 'failed', 'working', 'done'])
  const needs = view.q('[data-feed-group="attention"]')[0]

  assert.ok(needs.querySelector('[data-proposal="Agenda"]'), 'the proposal waits on the person')
  assert.ok(needs.querySelector('[data-feed-row="a1"]'))
  assert.equal(needs.querySelector('button[aria-expanded]')?.textContent, 'Needs you2')
  await view.unmount()
})

test('a long group shows its first rows and "Show more", and folds away', async () => {
  const view = await render()
  const doneRows = () => view.q('[data-feed-group="done"] [data-feed-row]').length
  const group = view.q('[data-feed-group="done"]')[0]

  assert.equal(doneRows(), FEED_GROUP_LIMIT)
  const more = [...group.querySelectorAll('button')].find((b) => b.textContent === 'Show 2 more')

  assert.ok(more)
  await click(more)
  assert.equal(doneRows(), 7)
  await click(group.querySelector('button[aria-expanded]'))
  assert.equal(doneRows(), 0)
  await view.unmount()
})

test('a row opens its chat, and only a question offers Reply, which goes to the Inbox', async () => {
  const view = await render()
  const working = view.q('[data-feed-row="w1"]')[0]
  const asking = view.q('[data-feed-row="a1"]')[0]

  assert.ok(working.textContent?.includes('Inbox · Sonnet'))
  assert.equal(working.querySelector('button[aria-label="Reply"]'), null)
  await click(working.querySelector('button[aria-label="Open"]'))
  await click(asking.querySelector('button[aria-label="Reply"]'))
  assert.deepEqual(view.opened, ['w1'])
  assert.deepEqual(answered, ['a1'])
  await view.unmount()
})

test('the state chips, the search and a Bot filter the list', async () => {
  const view = await render()
  const chip = view.q('button[aria-pressed]').find((b) => b.textContent === 'Needs you1')

  await click(chip)
  await click(view.q('ul[aria-label="Agents"] button')[0])
  assert.deepEqual(changes, [{ tab: 'needs' }, { botId: 'inbox' }])
  await view.unmount()
})

test('notices and settings: behind a button beside the list, and beside it when expanded', async () => {
  const side = await render(false)

  assert.equal(side.q('[data-overview]').length, 0)
  await click(side.q('button[title="Notices, Specialists and settings"]')[0])
  assert.equal(side.q('[data-overview]').length, 1)
  await side.unmount()
  const wide = await render(true)

  assert.equal(wide.q('[data-overview]').length, 1)
  assert.equal(wide.q('button[title="Notices, Specialists and settings"]').length, 0)
  await wide.unmount()
})

test('a server without BERGA says so', async () => {
  enabled = false
  const view = await render()

  assert.equal(view.q('[data-feed-group]').length, 0)
  assert.ok(dom.document.body.textContent?.includes('not available on this server'))
  await view.unmount()
})

test('a row says who asked, its project and its pull requests, and a pull request opens outside', async () => {
  const view = await render()
  const working = view.q('[data-feed-row="w1"]')[0]
  const prs = [...working.querySelectorAll('[data-feed-pr]')]

  assert.equal(working.querySelector('[title="Duda"]')?.textContent, 'D', 'the requester’s initial')
  assert.ok(working.textContent?.includes('Site'))
  assert.deepEqual(
    prs.map((pr) => [pr.getAttribute('data-feed-pr'), pr.textContent]),
    [
      ['merged', '#12 Merged'],
      ['open', '#13 Open'],
    ],
  )
  assert.equal(prs[0].getAttribute('title'), 'o/r#12')
  await click(prs[0])
  assert.deepEqual(external, ['https://github.com/o/r/pull/12'])
  assert.equal(view.opened.length, 0, 'the chat stays where it is')
  const asking = view.q('[data-feed-row="a1"]')[0]

  assert.equal(asking.querySelectorAll('[data-feed-pr]').length, 0, 'an older row shows none')
  await view.unmount()
})

test('Retry waits while the tower is loading again', async () => {
  for (const isFetching of [false, true]) {
    unloaded = { isFetching }
    const view = await render()
    const retry = view.q('button').find((b) => b.textContent === 'Retry')

    assert.equal(retry?.hasAttribute('disabled'), isFetching)
    await view.unmount()
  }
})

test('the narrow feed shows simultaneous work and questions without hiding overall progress', async () => {
  requests.push({
    id: 'campaign',
    title: 'Campaign',
    originSessionId: 'origin',
    status: 'attention',
    canStop: true,
    createdAt: '',
    steps: [{ status: 'running' }, { status: 'attention' }, { status: 'pending' }],
  })
  const view = await render()
  const row = view.q('[data-feed-row="request:campaign"]')[0]

  assert.match(row.textContent ?? '', /1 in progress · 1 awaiting a response/)
  assert.match(row.textContent ?? '', /0 of 3 steps/)
  const button = row.querySelector('button[aria-describedby]')

  assert.ok(button)
  assert.ok(button.getAttribute('aria-describedby'))
  await click(button)
  assert.deepEqual(view.opened, ['origin'])
  await view.unmount()
})

test('one limit note on the right request, gone on resume, questions take precedence', async () => {
  const step = { status: 'running', usageHeld: true }
  const request = {
    id: 'one',
    title: 'Orders',
    originSessionId: 'o',
    status: 'running',
    createdAt: new Date().toISOString(),
    steps: [step],
  }

  requests.push(request, { ...request, id: 'two', steps: [step, { status: 'waiting' }] })
  dom.document.documentElement.dir = 'rtl'
  try {
    for (const held of [true, true, false]) {
      step.usageHeld = held
      const view = await render()

      assert.equal(
        view.q('[data-feed-row="request:one"]')[0]?.textContent?.includes('Usage limit reached'),
        held,
      )
      assert.equal(
        view.q('[data-feed-row="request:two"]')[0]?.textContent?.includes('Usage limit reached'),
        false,
      )
      assert.equal(view.q('[data-feed-row="request:one"]').length, 1)
      await view.unmount()
    }
  } finally {
    dom.document.documentElement.dir = 'ltr'
  }
})

test('a required review reports the evidence state on the request row', async () => {
  requests.push(
    ...[
      ['Requested reviewer', 'running', null],
      ['Reviewer not confirmed', 'done', null],
      ['Confirmed reviewer', 'done', 'reviewer-b'],
    ].map(([label, status, confirmedModel], index) => ({
      id: `review-${String(index)}`,
      status,
      title: `Review ${String(index)}`,
      createdAt: '2026-12-17T12:00:00Z',
      originSessionId: 'berga',
      steps: [{ status, reviewer: { requestedModel: 'reviewer-b', confirmedModel } }],
      label,
    })),
  )
  const view = await render()

  requests.forEach(({ label, id }) =>
    assert.ok(
      view.q(`[data-feed-row="request:${String(id)}"]`)[0]?.textContent?.includes(String(label)),
    ),
  )
  await view.unmount()
})
