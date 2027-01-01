import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RepickTab, TopicRepick } from './useTopicRepick'

const toasts: string[] = []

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
  CustomEvent: dom.CustomEvent,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const calls: unknown[][] = []
let capabilities: string[] = []
let stored: unknown[] = []
let refusal: Error | undefined

Object.assign(dom, {
  api: {
    mexericaListBotTopics: async () => ({
      topics: [{ sessionId: 'topic-a', title: '' }],
      capabilities,
    }),
    agentGetConversation: async () => ({ messages: stored }),
    agentGetSessionConfig: async () => ({
      options: [{ id: 'model', kind: 'model', currentValue: 'fixture-model' }],
    }),
    mexericaSetBotTopicModel: async (...args: unknown[]) => {
      calls.push(args)
      if (refusal) throw refusal
      const { runtimeId } = args[3] as { runtimeId: string }

      return { runtimeId, runtimeLabel: 'Fixture connection', agentRuntime: 'codex' }
    },
  },
})

const { useTopicRepick } = await import('./useTopicRepick')
const { parseAtlasError } = await import('../../api/errors')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

const empty: RepickTab = {
  sessionId: 'topic-a',
  runtimeId: 'connection-a',
  botTopicOf: 'bot-1',
  messages: [],
  queued: [],
  streaming: false,
  readOnly: false,
  foreign: undefined,
}
const moves: unknown[] = []
let repick: TopicRepick | undefined

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

async function mount(tab: Partial<RepickTab> = {}) {
  function Probe() {
    repick = useTopicRepick('equipe', { ...empty, ...tab }, (patch) => moves.push(patch))

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(async () => root.render(createElement(Probe)))
  await settle()
  await settle()

  return root
}

beforeEach(() => {
  queryClient.clear()
  calls.length = 0
  moves.length = 0
  toasts.length = 0
  capabilities = ['model', 'instructions', 'repick_model']
  stored = []
  refusal = undefined
  repick = undefined
})

const refused = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'server words', code })}`)

test('an untouched topic takes another model on its connection, only for itself', async () => {
  const root = await mount()

  await act(async () => repick?.setModel('fixture-other'))

  assert.deepEqual(calls, [
    ['equipe', 'bot-1', 'topic-a', { runtimeId: 'connection-a', modelId: 'fixture-other' }],
  ])
  assert.deepEqual(moves, [
    { runtimeId: 'connection-a', runtimeLabel: 'Fixture connection', agentRuntime: 'codex' },
  ])
  await act(() => root.unmount())
})

test('another connection keeps the model the topic was on', async () => {
  const root = await mount()

  await act(async () => repick?.moveTo('connection-b'))

  assert.deepEqual(calls, [
    ['equipe', 'bot-1', 'topic-a', { runtimeId: 'connection-b', modelId: 'fixture-model' }],
  ])
  assert.deepEqual(toasts, [])
  await act(() => root.unmount())
})

test('a refused pick says why in the app’s words and changes nothing here', async () => {
  const root = await mount()

  refusal = refused('model_unavailable')
  await act(async () => repick?.moveTo('connection-b'))
  refusal = refused('topic_started')
  const error = await repick?.setModel('fixture-other').then(
    () => undefined,
    (caught: unknown) => caught,
  )

  assert.deepEqual(toasts, ['That model can no longer be used here. Choose another.'])
  assert.equal(parseAtlasError(error).message, 'This topic keeps the model it was started with.')
  assert.deepEqual(moves, [])
  await act(() => root.unmount())
})

test('a change that was not confirmed reads the settings again', async () => {
  const root = await mount()
  let reread = 0
  const count = () => reread++

  window.addEventListener('nuphos:conversation-runtime-moved', count)
  refusal = new Error('fetch failed')
  await act(async () => repick?.moveTo('connection-b'))
  window.removeEventListener('nuphos:conversation-runtime-moved', count)

  assert.equal(reread, 1)
  assert.deepEqual(toasts, ['The change was not confirmed. Checking the current settings.'])
  assert.deepEqual(moves, [])
  await act(() => root.unmount())
})

test('a send the server did not store leaves the topic open to another model', async () => {
  const root = await mount({ messages: [{ role: 'user' }] as RepickTab['messages'] })

  assert.ok(repick)
  await act(() => root.unmount())
})

test('a topic that started may change a model that is gone', async () => {
  stored = [{ role: 'user' }]
  const root = await mount({
    messages: stored as RepickTab['messages'],
    runtimeState: { state: 'dormant', modelOff: true } as RepickTab['runtimeState'],
  })

  await act(async () => repick?.moveTo('connection-b'))
  assert.equal(calls.length, 1)
  await act(() => root.unmount())
})

for (const [why, tab, set] of [
  [
    'the server does not offer it',
    {},
    () => {
      capabilities = ['model', 'instructions']
    },
  ],
  [
    'a message is stored',
    { messages: [{ role: 'user' }] },
    () => {
      stored = [{ role: 'user' }]
    },
  ],
  ['a reply is running', { streaming: true }, () => {}],
  ['a message waits to be sent', { queued: [{ id: 'q-1', content: 'x' }] }, () => {}],
  ['the chat is read only', { readOnly: true }, () => {}],
  ['it is not a topic', { botTopicOf: undefined }, () => {}],
] as const)
  test(`no change is offered when ${why}`, async () => {
    set()
    const root = await mount(tab as Partial<RepickTab>)

    assert.equal(repick, undefined)
    await act(() => root.unmount())
  })
