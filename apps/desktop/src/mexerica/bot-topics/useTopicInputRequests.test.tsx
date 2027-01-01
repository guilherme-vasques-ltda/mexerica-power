import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

const question = {
  id: 'ask-1',
  category: 'preference',
  question: 'Which format?',
  options: ['List', 'Prose'],
  askedAt: '2026-12-31T10:00:00.000Z',
  status: 'open',
}
let detail: Record<string, unknown>
let reads = 0

Object.assign(dom, {
  api: {
    agentGetConversation: async () => {
      reads += 1

      return { sessionId: 'topic-a', messages: [], ...detail }
    },
  },
})

const { useTopicInputRequests } = await import('./useTopicInputRequests')
const { reloadListings } = await import('../../views/inbox/inboxListing')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

type Queue = ReturnType<typeof useTopicInputRequests>

async function mount(bot: string | undefined) {
  const seen: { queue: Queue } = { queue: undefined }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  function Probe() {
    seen.queue = useTopicInputRequests('team-a', 'topic-a', bot)

    return null
  }
  const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)))

  await act(async () =>
    root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe))),
  )
  await settle()

  return { seen, settle, unmount: () => act(async () => root.unmount()) }
}
const ids = (queue: Queue) => queue?.requests.map(({ inputRequest }) => inputRequest.id)

beforeEach(() => {
  queryClient.clear()
  reads = 0
  detail = { inputRequests: [question] }
})

test('a topic reads its own open question, which the pending listing leaves out', async () => {
  const view = await mount('bot-a')

  assert.equal(view.seen.queue?.loaded, true)
  assert.deepEqual(ids(view.seen.queue), ['ask-1'])
  await view.unmount()
})

test('a question asked or closed later follows the reload of the listing', async () => {
  detail = {}
  const view = await mount('bot-a')

  assert.deepEqual(ids(view.seen.queue), [])
  detail = { inputRequests: [question] }
  reloadListings()
  await view.settle()
  assert.deepEqual(ids(view.seen.queue), ['ask-1'])
  await view.unmount()
})

test('any other conversation keeps the listing and reads nothing more', async () => {
  const view = await mount(undefined)

  assert.equal(view.seen.queue, undefined)
  assert.equal(reads, 0)
  await view.unmount()
})
