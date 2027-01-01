import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaRequest } from '../contract'
import type { ReactNode } from 'react'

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

const silent = (name: string): unknown =>
  new Proxy(
    () =>
      name.startsWith('on') || name === 'subscribe'
        ? () => {}
        : Promise.resolve({ groups: [], conversations: [] }),
    { get: (_target, key: string) => (key === 'then' ? undefined : silent(key)) },
  )

Reflect.set(dom, 'api', silent('api'))

const answers: unknown[][] = []
const opened: string[] = []
const asked = {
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
const waiting = {
  sessionId: 'mail',
  title: 'Answer the accountant',
  source: 'task',
  status: 'attention',
  live: 'attention',
  updatedAt: new Date().toISOString(),
  owned: true,
}
let rows: (typeof waiting)[] = []
let towerReads = 0

const realInbox = await import('../../../views/inbox/useInbox')

mock.module('../../../views/inbox/useInbox', () => ({
  ...realInbox,
  answerDecision: async (...args: unknown[]) => {
    answers.push(args)
    rows = []

    return true
  },
}))
mock.module('../useTower', () => ({
  useTower: () => {
    towerReads += 1

    return {
      tower: { isPending: false, hasNextPage: false, refetch: async () => {} },
      page: { requests: [], proposals: [], bots: [] },
      rows,
      names: new Map(),
      questionFor: () => asked,
    }
  },
}))

const realQueries = await import('../queries')

mock.module('../queries', () => ({ ...realQueries, useBergaEnabled: () => true }))

const { queryClient } = await import('../../../lib/query/client')
const { BergaAssistantMessage } = await import('../BergaSpeech')
const { UserMessage } = await import('../../../components/agent/panel/UserMessage')
const { BergaScreenContext } = await import('./context')
const { RequestLine } = await import('./RequestLine')
const { useWaitingLine } = await import('./useWaitingLine')
const { resetTowerColumnForTest, setTowerColumn } = await import('./column')
const { TowerColumn } = await import('./TowerColumn')
const { ConversationMessageList } =
  await import('../../../components/agent/panel/conversationMessageList')

await import('../../work-tree/WorkQuestion')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  answers.length = 0
  opened.length = 0
  towerReads = 0
  rows = []
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  resetTowerColumnForTest()
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function render(node: ReactNode, screen: boolean) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const draw = (next: ReactNode) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(BergaScreenContext.Provider, { value: screen }, next),
        ),
      ),
    )

  await draw(node)
  await settle()

  return {
    container,
    draw,
    find: (selector: string) => container.querySelector(selector),
    text: () => container.textContent,
    click: async (name: string) => {
      const button = [...container.querySelectorAll('button')].find((one) =>
        one.textContent?.includes(name),
      )

      assert.ok(button, name)
      await act(async () => button.click())
      await settle()
    },
    unmount: () => act(() => root.unmount()),
  }
}

const mine = {
  id: 'u',
  role: 'user',
  parts: [{ type: 'text', text: 'Hello' }],
  metadata: { sender: { type: 'user', id: 'me', displayName: 'Ana Souza' } },
}
const reply = { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'Hi' }] }
const messages = (berga: boolean) =>
  createElement(
    'div',
    null,
    createElement(UserMessage, { message: mine as never }),
    createElement(BergaAssistantMessage, {
      tab: { berga, sessionId: 's' },
      message: reply as never,
      streaming: false,
      now: 0,
      isLatestReply: true,
    }),
  )

test("with the switch off the messages keep the person's name and Berga's bubble", async () => {
  const view = await render(messages(true), false)

  assert.match(view.text() ?? '', /Ana Souza/u)
  assert.match(view.container.innerHTML, /bg-state-selected/u)
  assert.doesNotMatch(view.container.innerHTML, /hover:none/u)
  await view.unmount()
})

test('with the switch on the person has no name and Berga writes without a bubble', async () => {
  const view = await render(messages(true), true)

  assert.doesNotMatch(view.text() ?? '', /Ana Souza/u)
  assert.doesNotMatch(view.find('[data-berga-speech]')?.innerHTML ?? '', /bg-state-selected/u)
  assert.match(view.container.innerHTML, /hover:none/u)
  await view.unmount()
})

const chat = (berga: boolean) =>
  createElement(ConversationMessageList, {
    visible: false,
    teamId: 'team',
    tab: {
      id: 't',
      sessionId: 's',
      title: 'Chat',
      berga,
      messages: [mine, reply],
      streaming: false,
    },
    lastMsg: reply,
    now: 0,
    statusLabel: null,
    hasEarlier: false,
    captureEarlierAnchor: () => {},
    onWaitingCardDrawn: () => {},
    isTeamAdmin: false,
    onRequestFeedbackComment: () => {},
  } as never)

test("another Agent's chat is untouched with the switch on", async () => {
  const other = await render(chat(false), true)

  assert.match(other.text() ?? '', /Ana Souza/u)
  assert.ok(other.find('.px-3'))
  await other.unmount()
  const berga = await render(chat(true), true)

  assert.doesNotMatch(berga.text() ?? '', /Ana Souza/u)
  await berga.unmount()
})

const request: BergaRequest = {
  id: 'r',
  title: 'Check the folder',
  status: 'running',
  createdAt: '2026-12-31T09:00:00Z',
  originSessionId: 'berga',
  canStop: true,
  steps: [
    { botId: 'fix', title: 'List it', status: 'done', sessionId: 'one' },
    { botId: 'fix', title: 'Sum it up', status: 'running', sessionId: 'two' },
  ],
}
const line = (over: Partial<BergaRequest> = {}) =>
  createElement(RequestLine, {
    request: { ...request, ...over },
    live: true,
    teamId: 'team',
    names: new Map([['fix', 'Upkeep']]),
    refresh: async () => {},
    onOpenConversation: (id: string) => opened.push(id),
  })

test('the closed request says how far its steps are, and opens into them', async () => {
  const view = await render(line(), true)
  const trigger = view.find('button')

  assert.equal(trigger?.getAttribute('aria-expanded'), 'false')
  assert.match(view.text() ?? '', /Check the folder.*Upkeep.*50%/u)
  assert.doesNotMatch(view.text() ?? '', /Sum it up/u)
  await view.click('Check the folder')
  assert.equal(trigger?.getAttribute('aria-expanded'), 'true')
  assert.match(view.text() ?? '', /List it.*Sum it up/u)
  assert.match(view.text() ?? '', /Stop request/u)
  await view.click('Open conversation')
  assert.deepEqual(opened, ['two'])
  await view.unmount()
})

test('without steps it says the state in words, and a waiting part says so', async () => {
  const view = await render(line({ steps: [] }), true)

  assert.doesNotMatch(view.text() ?? '', /%/u)
  assert.match(view.text() ?? '', /Running|In progress/u)
  await view.draw(line({ steps: [{ botId: 'fix', title: 'Ask', status: 'attention' }] }))
  assert.match(view.text() ?? '', /Waiting for you/u)
  assert.doesNotMatch(view.text() ?? '', /%/u)
  await view.unmount()
})

function Above({ berga }: { berga: boolean }) {
  return createElement(
    'div',
    null,
    useWaitingLine('team', 'me', berga, (id) => opened.push(id)),
  )
}

/** Berga's chat as the screen wires it: the column beside the line above the box. */
const beside = () =>
  createElement(
    'div',
    null,
    createElement(TowerColumn, {
      teamId: 'team',
      userId: 'me',
      summaryOpen: false,
      onOpenConversation: () => {},
    }),
    createElement(Above, { berga: true }),
  )

test('with the switch off, or in another chat, the line never reads the tower', async () => {
  rows = [waiting]
  setTowerColumn({ open: false })
  for (const [screen, berga] of [
    [false, true],
    [true, false],
  ] as const) {
    const view = await render(createElement(Above, { berga }), screen)

    assert.equal(view.find('[data-waiting-line]'), null)
    assert.equal(towerReads, 0)
    await view.unmount()
  }
})

test('with the column open there is no line', async () => {
  rows = [waiting]
  setTowerColumn({ open: true })
  const view = await render(beside(), true)

  assert.equal(view.find('[data-waiting-line]'), null)
  await view.unmount()
})

test('collapsed, the line answers in place and leaves with the last one', async () => {
  rows = [waiting]
  setTowerColumn({ open: false })
  const view = await render(beside(), true)

  assert.match(view.text() ?? '', /1 waits for your answer/u)
  await view.click('1 waits for your answer')
  assert.match(view.text() ?? '', /Renew for one year or two\?/u)
  await view.click('2 years')
  assert.equal(answers[0]?.[2], 'q1')
  await view.draw(beside())
  await settle()
  assert.equal(view.find('[data-waiting-line]'), null)
  await view.unmount()
})

test('each step opens its own conversation, names who when several, and shows its cost', async () => {
  const until = {
    pullRequest: '',
    attempt: 1,
    maxAttempts: 1,
    maxCostUsd: 5,
    costUsd: 0.5,
    attempts: [],
  }
  const view = await render(
    line({
      steps: [
        { botId: 'fix', title: 'List it', status: 'done', sessionId: 'one', until },
        {
          botId: 'mail',
          title: 'Send it',
          status: 'pending',
          until,
          project: { id: 'p', name: 'Aurora' },
        },
      ],
    }),
    true,
  )

  await view.click('Check the folder')
  assert.match(view.text() ?? '', /List itUpkeep.*Send itJob · Aurora/u)
  assert.match(view.text() ?? '', /≈/u)
  assert.equal(
    [...view.container.querySelectorAll('button')].some((one) =>
      one.textContent?.includes('Send it'),
    ),
    false,
  )
  await view.click('List it')
  assert.deepEqual(opened, ['one'])
  await view.unmount()
})
