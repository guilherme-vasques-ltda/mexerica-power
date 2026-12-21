import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, Fragment } from 'react'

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

type Answer = { resolve: () => void; reject: (error: Error) => void }

const calls: unknown[][] = []
const pending: Answer[] = []
let listed: unknown = { topics: [] }

Object.assign(dom, {
  api: {
    mexericaListBotTopics: (...args: unknown[]) => {
      calls.push(['list', ...args])

      return Promise.resolve(listed)
    },
    mexericaAnswerTopicDecision: (...args: unknown[]) => {
      calls.push(['answer', ...args])

      return new Promise<void>((resolve, reject) => pending.push({ resolve, reject }))
    },
  },
})

const { useTopicDecisionRows } = await import('./TopicDecisions')
const { queryClient } = await import('../../lib/query/client')
const { answeringInbox } = await import('../../views/inbox/useInbox')
const { createRoot } = await import('react-dom/client')

function Rows({ bot }: { bot?: string }) {
  const rows = useTopicDecisionRows('equipe', bot)

  return createElement(
    Fragment,
    null,
    rows.map((row) => createElement('div', { key: row.key, 'data-row': row.key }, row.node)),
  )
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

async function mount(bot: string | undefined = 'bot-1') {
  const container = dom.document.createElement('div')

  dom.document.body.appendChild(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(createElement(Rows, { bot })))
  await settle()

  return { container, root }
}

const rowKeys = (container: { querySelectorAll: (s: string) => ArrayLike<Element> }) =>
  Array.from(container.querySelectorAll('[data-row]')).map((row) => row.getAttribute('data-row'))

const button = (container: { querySelectorAll: (s: string) => ArrayLike<Element> }, text: string) =>
  Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent ?? '').includes(text),
  ) as unknown as HTMLButtonElement

async function reload() {
  await act(() => queryClient.invalidateQueries())
  await settle()
}

const tone = (id: string, question = 'Qual tom usar?') => ({
  id,
  category: 'preference',
  question,
  options: ['Formal', 'Leve'],
})

beforeEach(() => {
  queryClient.clear()
  calls.length = 0
  pending.length = 0
  listed = { topics: [] }
})

test('each topic decision shows once in the Bot chat, naming its topic', async () => {
  listed = {
    topics: [
      { sessionId: 'topic-a', title: '', decisions: [tone('d-1')] },
      { sessionId: 'topic-b', title: 'Viagem fictícia', decisions: [tone('d-2')] },
      { sessionId: 'topic-c', title: '' },
    ],
  }
  const { container, root } = await mount()

  assert.deepEqual(rowKeys(container), ['topic-question-topic-a:d-1', 'topic-question-topic-b:d-2'])
  const sources = Array.from(container.querySelectorAll('header')).map((h) => h.textContent)

  assert.deepEqual(sources, ['Topic 1', 'Viagem fictícia'])
  assert.equal(container.querySelector('header button'), null, 'the source opens nothing')
  await act(() => root.unmount())
})

test('another chat, or a server without topics, shows none and asks nothing', async () => {
  const { container, root } = await mount('')

  assert.deepEqual(rowKeys(container), [])
  assert.deepEqual(calls, [])
  await act(() => root.unmount())
  listed = { conversations: [] }
  const older = await mount()

  assert.deepEqual(rowKeys(older.container), [])
  await act(() => older.root.unmount())
})

test('a reload or a listing in another order never duplicates a card', async () => {
  listed = {
    topics: [{ sessionId: 'topic-a', title: '', decisions: [tone('d-1'), tone('d-2')] }],
  }
  const { container, root } = await mount()

  listed = {
    topics: [
      { sessionId: 'topic-a', title: '', decisions: [tone('d-2'), tone('d-1'), tone('d-1')] },
    ],
  }
  await reload()
  await reload()
  assert.deepEqual(rowKeys(container).sort(), [
    'topic-question-topic-a:d-1',
    'topic-question-topic-a:d-2',
  ])
  await act(() => root.unmount())
})

test('two alike questions answered out of order each go to their own topic and id', async () => {
  listed = {
    topics: [
      { sessionId: 'topic-a', title: '', decisions: [tone('d-1')] },
      { sessionId: 'topic-b', title: '', decisions: [tone('d-2')] },
    ],
  }
  const { container, root } = await mount()
  const second = container.querySelector('[data-topic-question="topic-b"]') as unknown as Element

  await act(async () => button(second as never, 'Leve').click())
  await settle()
  assert.deepEqual(
    calls.filter(([kind]) => kind === 'answer'),
    [['answer', 'equipe', 'topic-b', 'd-2', 'bot-1', { choices: ['Leve'] }]],
  )
  assert.deepEqual(rowKeys(container), ['topic-question-topic-a:d-1'], 'it leaves at once')
  await act(async () => pending[0].resolve())
  listed = { topics: [{ sessionId: 'topic-a', title: '', decisions: [tone('d-1')] }] }
  await settle()

  const first = container.querySelector('[data-topic-question="topic-a"]') as unknown as Element

  await act(async () => button(first as never, 'Formal').click())
  await settle()
  assert.deepEqual(calls.filter(([kind]) => kind === 'answer')[1], [
    'answer',
    'equipe',
    'topic-a',
    'd-1',
    'bot-1',
    { choices: ['Formal'] },
  ])
  assert.deepEqual(rowKeys(container), [])
  await act(() => root.unmount())
})

test('the same id in two topics: answering one, in reverse order, hides only that one', async () => {
  listed = {
    topics: [
      { sessionId: 'topic-0', title: '', decisions: [tone('choice')] },
      { sessionId: 'topic-1', title: '', decisions: [tone('choice')] },
    ],
  }
  const { container, root } = await mount()
  const card = (topic: string) =>
    container.querySelector(`[data-topic-question="${topic}"]`) as unknown as never

  await act(async () => button(card('topic-1'), 'Leve').click())
  await settle()
  assert.deepEqual(rowKeys(container), ['topic-question-topic-0:choice'])
  await act(async () => pending[0].reject(new Error('Recusada no assunto 2.')))
  await settle()
  assert.deepEqual(rowKeys(container), [
    'topic-question-topic-0:choice',
    'topic-question-topic-1:choice',
  ])
  assert.doesNotMatch((card('topic-0') as Element).textContent ?? '', /Recusada/)
  assert.match((card('topic-1') as Element).textContent ?? '', /Recusada no assunto 2\./)

  await act(async () => button(card('topic-1'), 'Leve').click())
  await settle()
  assert.deepEqual(rowKeys(container), ['topic-question-topic-0:choice'])
  await act(async () => button(card('topic-0'), 'Formal').click())
  await settle()
  assert.deepEqual(rowKeys(container), [])
  assert.deepEqual(
    calls.filter(([kind]) => kind === 'answer').map(([, , topic, id]) => [topic, id]),
    [
      ['topic-1', 'choice'],
      ['topic-1', 'choice'],
      ['topic-0', 'choice'],
    ],
  )
  for (const answer of pending.slice(1)) await act(async () => answer.resolve())
  await act(() => root.unmount())
})

test('another question answered here with the same id hides no topic card', async () => {
  listed = { topics: [{ sessionId: 'topic-a', title: '', decisions: [tone('shared-id')] }] }
  const { container, root } = await mount()
  const elsewhere = Promise.withResolvers<null>()

  await act(async () => void answeringInbox('shared-id', elsewhere.promise))
  await settle()
  assert.deepEqual(rowKeys(container), ['topic-question-topic-a:shared-id'])
  await act(async () => elsewhere.resolve(null))
  await act(() => root.unmount())
})

test('a refused answer brings the card back with the server words', async () => {
  listed = { topics: [{ sessionId: 'topic-a', title: '', decisions: [tone('d-9')] }] }
  const { container, root } = await mount()

  await act(async () => button(container as never, 'Formal').click())
  await settle()
  assert.deepEqual(rowKeys(container), [])
  await act(async () => pending[0].reject(new Error('Esta pergunta já foi respondida.')))
  await settle()
  assert.deepEqual(rowKeys(container), ['topic-question-topic-a:d-9'])
  assert.match(container.textContent ?? '', /Esta pergunta já foi respondida\./)
  await act(() => root.unmount())
})

test('a decision the topic withdrew leaves on the next listing', async () => {
  listed = {
    topics: [{ sessionId: 'topic-a', title: '', decisions: [tone('d-1'), tone('d-3')] }],
  }
  const { container, root } = await mount()

  listed = { topics: [{ sessionId: 'topic-a', title: '', decisions: [tone('d-3')] }] }
  await reload()
  assert.deepEqual(rowKeys(container), ['topic-question-topic-a:d-3'])
  listed = { topics: [{ sessionId: 'topic-a', title: '' }] }
  await reload()
  assert.deepEqual(rowKeys(container), [])
  await act(() => root.unmount())
})

test('a tool approval listed by mistake is never shown nor answerable here', async () => {
  listed = {
    topics: [
      {
        sessionId: 'topic-a',
        title: '',
        decisions: [{ id: 'd-x', category: 'tool-approval', question: 'Rodar comando?' }],
      },
    ],
  }
  const { container, root } = await mount()

  assert.deepEqual(rowKeys(container), [])
  await act(() => root.unmount())
})
