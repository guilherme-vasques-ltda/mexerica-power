import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

type Row = {
  sessionId: string
  title: string
  isOwner?: boolean
  archivedAt?: string
  generalAccess?: string
}

let rows: Row[] = []
const toasts: string[] = []

mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: rows }),
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (title: string) => toasts.push(title),
    error: (title: string) => toasts.push(title),
  },
}))

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const calls: unknown[][] = []
let listAnswer: () => Promise<unknown> = async () => ({ topics: [] })
let createAnswer: () => Promise<unknown> = async () => ({ sessionId: 'topic-new', title: '' })

Object.assign(dom, {
  api: {
    mexericaListBotTopics: (...args: unknown[]) => {
      calls.push(['list', ...args])

      return listAnswer()
    },
    mexericaCreateBotTopic: (...args: unknown[]) => {
      calls.push(['create', ...args])

      return createAnswer()
    },
    agentGetConversation: (...args: unknown[]) => {
      calls.push(['detail', ...args])

      return Promise.resolve(null)
    },
    agentListConversations: (...args: unknown[]) => {
      calls.push(['listChats', ...args])

      return Promise.resolve({ conversations: [], nextCursor: null })
    },
  },
})

const { BotTopicStrip } = await import('./BotTopicStrip')
const { useBotTopicOf, resetBotTopicNotes } = await import('./topicOf')
const { queryClient } = await import('../../lib/query/client')
const { rememberOpenedConversation } = await import('../../lib/openedConversation')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof BotTopicStrip>[0]

const opened: string[] = []

async function mount(props: Partial<Props> = {}) {
  const container = dom.document.createElement('div')

  dom.document.body.appendChild(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = (next: Partial<Props>) =>
    act(async () => {
      root.render(
        createElement(BotTopicStrip, {
          teamId: 'equipe',
          bot: 'bot-1',
          current: 'chat-1',
          mainChatId: 'chat-1',
          onOpen: (id: string) => opened.push(id),
          ...next,
        }),
      )
    })

  await render(props)
  await settle()

  return { container, root, render }
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
const nav = (container: { querySelector: (s: string) => unknown }) => container.querySelector('nav')
const labels = (container: {
  querySelectorAll: (s: string) => ArrayLike<{ textContent: string }>
}) =>
  Array.from(container.querySelectorAll('nav button')).map((button) => button.textContent.trim())
const plus = (container: { querySelector: (s: string) => unknown }) =>
  container.querySelector('nav button[aria-label="Start blank"]') as HTMLButtonElement

beforeEach(() => {
  queryClient.clear()
  resetBotTopicNotes()
  calls.length = 0
  opened.length = 0
  toasts.length = 0
  rows = [{ sessionId: 'bot-1', title: 'Ana Fictícia', isOwner: true, generalAccess: 'none' }]
  listAnswer = async () => ({ topics: [] })
  createAnswer = async () => ({ sessionId: 'topic-new', title: '' })
})

test('an older server that refuses the list shows no strip and no +', async () => {
  listAnswer = async () => {
    throw new Error('Not Found')
  }
  const { container, root } = await mount()

  assert.equal(nav(container), null)
  assert.deepEqual(calls, [['list', 'equipe', 'bot-1']])
  await act(() => root.unmount())
})

test('an answer in another shape also hides the +', async () => {
  listAnswer = async () => ({ conversations: [] })
  const { container, root } = await mount()

  assert.equal(nav(container), null)
  await act(() => root.unmount())
})

for (const [why, row] of [
  ['shared with the team', { generalAccess: 'view' }],
  ['someone else’s', { isOwner: false }],
  ['archived', { archivedAt: '2026-12-01T00:00:00Z' }],
] as const)
  test(`a Bot ${why} is never asked for topics`, async () => {
    rows = [{ ...rows[0], ...row }]
    const { container, root } = await mount()

    assert.equal(nav(container), null)
    assert.deepEqual(calls, [])
    await act(() => root.unmount())
  })

test('the main chat first, then each topic; untitled ones get distinct names', async () => {
  listAnswer = async () => ({
    topics: [
      { sessionId: 'topic-a', title: '' },
      { sessionId: 'topic-b', title: 'Viagem fictícia' },
      { sessionId: 'topic-c', title: '  ' },
    ],
  })
  const { container, root } = await mount()

  assert.deepEqual(labels(container), [
    'Ana FictíciaMain conversation',
    'Topic 1',
    'Viagem fictícia',
    'Topic 3',
    '',
  ])
  const current = container.querySelector('[aria-current="page"]') as unknown as HTMLElement

  assert.match(current.textContent, /Ana Fictícia/)
  assert.ok(plus(container))
  await act(() => root.unmount())
})

test('+ opens an empty topic of the same Bot and goes there', async () => {
  createAnswer = async () => {
    listAnswer = async () => ({ topics: [{ sessionId: 'topic-new', title: '' }] })

    return { sessionId: 'topic-new', title: '' }
  }
  const { container, root } = await mount()

  await act(async () => plus(container).click())
  await settle()

  assert.deepEqual(
    calls.filter(([kind]) => kind === 'create'),
    [['create', 'equipe', 'bot-1', undefined]],
  )
  assert.deepEqual(opened, ['topic-new'])
  assert.deepEqual(labels(container).slice(1, 2), ['Topic 1'])
  assert.equal(
    dom.document.querySelector('[role="status"]')?.textContent,
    'Blank conversation opened',
  )
  await act(() => root.unmount())
})

test('a late answer does not pull the person back after they moved to another Bot', async () => {
  const late = Promise.withResolvers<unknown>()

  createAnswer = () => late.promise
  rows.push({ sessionId: 'bot-2', title: 'Beto Fictício', isOwner: true, generalAccess: 'none' })
  const { container, root, render } = await mount()

  await act(async () => plus(container).click())
  await render({ bot: 'bot-2', current: 'chat-2', mainChatId: 'chat-2' })
  await act(async () => late.resolve({ sessionId: 'topic-late', title: '' }))
  await settle()

  assert.deepEqual(opened, [])
  assert.deepEqual(queryClient.getQueryData(['team', 'equipe', 'mexerica-bot-topics', 'bot-1']), {
    topics: [{ sessionId: 'topic-late', title: '' }],
    capabilities: [],
  })
  assert.deepEqual(queryClient.getQueryData(['team', 'equipe', 'mexerica-bot-topics', 'bot-2']), {
    topics: [],
    capabilities: [],
  })
  await act(() => root.unmount())
})

test('a failed + says so and stays put', async () => {
  createAnswer = async () => {
    throw new Error('boom')
  }
  const { container, root } = await mount()

  await act(async () => plus(container).click())
  await settle()

  assert.deepEqual(opened, [])
  assert.deepEqual(toasts, ['Could not open the blank conversation'])
  await act(() => root.unmount())
})

test('back from a topic lands on the very chat the person came from, among old ones', async () => {
  listAnswer = async () => ({ topics: [{ sessionId: 'topic-a', title: '' }] })
  const { container, root, render } = await mount({
    current: 'chat-old-2',
    mainChatId: 'chat-old-2',
  })

  await render({ current: 'topic-a', mainChatId: undefined })
  await settle()
  const main = container.querySelector('nav button') as unknown as HTMLElement

  assert.equal(main.getAttribute('aria-current'), null)
  await act(async () => main.click())
  await settle()

  assert.deepEqual(opened, ['chat-old-2'])
  assert.equal(calls.filter(([kind]) => kind === 'listChats').length, 0)
  await act(() => root.unmount())
})

test('a topic is recognised from the detail the panel already loaded, with no extra read', async () => {
  const seen: (string | undefined)[] = []

  function Probe({ id }: { id: string }) {
    seen.push(useBotTopicOf(id))

    return null
  }
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(createElement(Probe, { id: 'topic-a' })))
  await act(async () =>
    rememberOpenedConversation({
      sessionId: 'topic-a',
      title: '',
      botTopicOf: 'bot-1',
      messages: [],
    } as never),
  )
  await act(async () =>
    rememberOpenedConversation({ sessionId: 'chat-9', title: 'x', messages: [] } as never),
  )

  assert.equal(seen.at(-1), 'bot-1')
  assert.equal(seen[0], undefined)
  assert.deepEqual(calls, [])
  await act(() => root.unmount())
})
