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

const answers: unknown[][] = []
const opened: string[] = []
const full: string[] = []
const question = {
  conversation: { sessionId: 'mail' },
  request: {
    id: 'q1',
    category: 'preference',
    question: 'Renew for one year or two?',
    options: ['1 year', '2 years'],
    askedAt: '2026-12-31T09:00:00Z',
    status: 'open',
  },
}
const page = { requests: [], proposals: [], bots: [] }
const row = (sessionId: string, title: string) => ({
  sessionId,
  title,
  source: 'task',
  status: 'attention',
  live: 'attention',
  updatedAt: new Date().toISOString(),
  owned: true,
})
let rows: ReturnType<typeof row>[] = []

const realInbox = await import('../../../views/inbox/useInbox')

mock.module('../../../views/inbox/useInbox', () => ({
  ...realInbox,
  answerDecision: async (...args: unknown[]) => {
    answers.push(args)

    return true
  },
}))
mock.module('../useTower', () => ({
  useTower: () => ({
    tower: { isPending: false, hasNextPage: false, refetch: async () => {} },
    page,
    rows,
    names: new Map(),
    questionFor: ({ sessionId }: { sessionId: string }) =>
      sessionId === 'mail' ? question : undefined,
  }),
}))
const realQueries = await import('../queries')

mock.module('../queries', () => ({
  ...realQueries,
  useBergaEnabled: () => true,
  useBergaAttention: () => ({ urgent: false, focus: false }),
}))
const realNavigation = await import('../navigation')

mock.module('../navigation', () => ({
  ...realNavigation,
  openFullControlTower: (teamId: string) => full.push(teamId),
}))
mock.module('../LazyTower', () => ({
  LazyTowerFeed: () => createElement('div', null, 'TOWER'),
}))

const { TowerSidePanel, TowerToggle } = await import('../TowerSide')

await import('./TowerColumn')
await import('../../work-tree/WorkQuestion')
const { setBergaScreen } = await import('./preference')
const { resetTowerColumnForTest } = await import('./column')
const { resetTowerPanelForTest, setTowerPanel } = await import('../tower-panel')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  answers.length = 0
  opened.length = 0
  full.length = 0
  rows = []
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  resetTowerColumnForTest()
  resetTowerPanelForTest()
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        'div',
        null,
        createElement(TowerToggle, { teamId: 'team', userId: 'u1' }),
        createElement(TowerSidePanel, {
          teamId: 'team',
          userId: 'u1',
          summaryOpen: false,
          onOpenConversation: (id: string) => opened.push(id),
        }),
      ),
    ),
  )
  await settle()

  return {
    column: () => dom.document.querySelector('[data-tower-column]'),
    toggle: () => dom.document.querySelector('[data-tower-toggle]'),
    text: () => dom.document.body.textContent,
    click: async (name: string) => {
      const button = [...dom.document.querySelectorAll('button')].find(
        (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
      )

      assert.ok(button, name)
      await act(async () => button.click())
      await settle()
    },
    unmount: () => act(() => root.unmount()),
  }
}

test('with the switch off the old panel stays', async () => {
  setTowerPanel({ open: true })
  const view = await render()

  assert.ok(dom.document.querySelector('[data-tower-panel]'))
  assert.equal(view.column(), null)
  await view.unmount()
})

test('the column starts open, collapses, comes back and remembers it', async () => {
  setBergaScreen('team', 'u1', true)
  const view = await render()

  assert.ok(view.column())
  assert.equal(view.toggle(), null)
  assert.match(view.text() ?? '', /What you ask Berga to do shows up here\./u)
  await view.click('See all work')
  assert.deepEqual(full, ['team'])
  await view.click('Collapse')
  assert.equal(view.column(), null)
  assert.ok(view.toggle())
  await view.click('Control tower')
  assert.ok(view.column())
  await view.unmount()
})

test('a question is answered in place, and what has none opens the conversation', async () => {
  setBergaScreen('team', 'u1', true)
  rows = [row('mail', 'Answer the accountant'), row('tool', 'Run a command')]
  const view = await render()

  assert.match(view.text() ?? '', /Renew for one year or two\?/u)
  assert.equal(opened.length, 0)
  await view.click('2 years')
  assert.equal(answers[0]?.[1], 'mail')
  assert.equal(answers[0]?.[2], 'q1')
  await view.click('Reply')
  assert.deepEqual(opened, ['tool'])
  await view.unmount()
})
