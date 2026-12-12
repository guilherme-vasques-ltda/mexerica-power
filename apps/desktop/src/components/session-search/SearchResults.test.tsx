import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef } from 'react'

import type { SearchFilter } from '../../mexerica/search/searchFilter'
import type { InboxQuestion } from '../../views/inbox/inboxItems'
import type { SessionResult } from './useSearchResults'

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

const conversation = (sessionId: string, title: string, kind?: 'channel') => ({
  sessionId,
  title,
  kind,
  firstMessage: '',
  messageCount: 0,
  createdAt: '2026-12-12T00:00:00Z',
  lastActiveAt: '2026-12-12T00:00:00Z',
})

let sessions: SessionResult[] = []
let questions: InboxQuestion[] | null = []
const opened: string[] = []

mock.module('../../lib/searchAnalytics', () => ({ trackSearch: () => {} }))
mock.module('./useSearchResults', () => ({
  useSearchResults: () => ({
    sessions,
    people: [],
    loading: false,
    error: false,
    recent: false,
    hasMore: false,
    loadingMore: false,
    loadMore: () => Promise.resolve(),
    retry: () => {},
  }),
}))
mock.module('../../views/inbox/useInboxQuestions', () => ({ useInboxQuestions: () => questions }))
mock.module('../agent/AgentAvatar', () => ({ AgentAvatar: () => null }))
mock.module('../channels/channelParts', () => ({ ChatIcon: () => null }))

const { SearchResults } = await import('./SearchResults')
const { sidebarMode } = await import('../sidebar/sidebarModeStore')
const { useInboxSelection } = await import('../../views/inbox/inboxSelection')
const { createRoot } = await import('react-dom/client')

const question = (id: string, text: string, title: string) =>
  ({
    conversation: conversation(`s-${id}`, title),
    request: { id, question: text },
  }) as unknown as InboxQuestion

beforeEach(() => {
  opened.length = 0
  sessions = [
    { conversation: conversation('bot-1', 'Aurora', 'channel') as never },
    { conversation: conversation('task-1', 'Contrato da Aurora') as never },
  ]
  questions = [
    question('q1', 'Posso enviar a proposta da Aurora?', 'Aurora'),
    question('q2', 'Confirma o pagamento?', 'Caixa'),
  ]
  dom.document.body.innerHTML = ''
})

async function render(query: string, filter: SearchFilter = 'all') {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  let selected: string | null = null
  const Watch = () => {
    selected = useInboxSelection('t1')

    return null
  }

  await act(() =>
    root.render(
      createElement(
        'div',
        null,
        createElement(Watch),
        createElement(SearchResults, {
          teamId: 't1',
          userId: 'u1',
          teamName: 'Time',
          mode: 'sessions',
          query,
          owner: null,
          filter,
          inputRef: createRef<HTMLInputElement>(),
          pending: false,
          loadPeople: () => Promise.resolve([]),
          onChoosePerson: () => {},
          onOpen: (id: string) => opened.push(`session:${id}`),
          onCommand: (id: string) => opened.push(`command:${id}`),
        }),
      ),
    ),
  )

  return { container, selected: () => selected, unmount: () => act(() => root.unmount()) }
}

test('what the Inbox asks is found beside Bots and Tasks, with its own heading', async () => {
  const view = await render('aurora')
  const text = view.container.textContent ?? ''

  assert.ok(text.includes('Bots'))
  assert.ok(text.includes('Tasks'))
  assert.ok(text.includes('Inbox'))
  assert.ok(text.includes('Posso enviar a proposta da Aurora?'))
  assert.equal(text.includes('Confirma o pagamento?'), false)
  await view.unmount()
})

test('choosing a question opens the Inbox on it, with the sidebar turned to the Inbox', async () => {
  const view = await render('aurora')
  const row = [...view.container.querySelectorAll('[role="option"]')].find((node) =>
    node.textContent?.includes('Posso enviar'),
  ) as unknown as HTMLElement

  await act(async () => row.click())
  assert.deepEqual(opened, ['command:team.inbox'])
  assert.equal(view.selected(), 'q1')
  assert.equal(sidebarMode('t1', 0), 2)
  await view.unmount()
})

test('the filter narrows the list to one kind', async () => {
  const bots = await render('aurora', 'bots')

  assert.equal(bots.container.textContent?.includes('Posso enviar'), false)
  assert.equal(bots.container.textContent?.includes('Contrato da Aurora'), false)
  await bots.unmount()
  const inbox = await render('aurora', 'inbox')

  assert.ok(inbox.container.textContent?.includes('Posso enviar'))
  assert.equal(inbox.container.textContent?.includes('Contrato da Aurora'), false)
  await inbox.unmount()
  const tasks = await render('aurora', 'tasks')

  assert.ok(tasks.container.textContent?.includes('Contrato da Aurora'))
  assert.equal(tasks.container.textContent?.includes('Posso enviar'), false)
  await tasks.unmount()
})

test('with no query the Inbox is not listed, and while it loads nothing is', async () => {
  const empty = await render('')

  assert.equal(empty.container.textContent?.includes('Posso enviar'), false)
  await empty.unmount()
  questions = null
  const loading = await render('aurora')

  assert.equal(loading.container.textContent?.includes('Posso enviar'), false)
  await loading.unmount()
})
