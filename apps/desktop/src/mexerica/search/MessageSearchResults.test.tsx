// Original clean-room tests for Mexerica (MEP-898).
import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { MessageSearchHit } from '../../../shared/mexerica/message-search'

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

const { MessageSearchResults } = await import('./MessageSearchResults')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
})

const hits: MessageSearchHit[] = [
  {
    sessionId: 's1',
    conversationTitle: 'Deploy Rollout',
    conversationKind: 'agent',
    isBot: false,
    messageId: 'm1',
    messageIndex: 4,
    role: 'assistant',
    senderName: 'Ana',
    createdAt: '2026-12-10T12:00:00Z',
    matchSource: 'message',
    snippet: 'Check the deploy checklist before release.',
    matchRanges: [{ start: 10, end: 16 }],
  },
  {
    sessionId: 's2',
    conversationTitle: 'Ops Channel',
    conversationKind: 'channel',
    isBot: false,
    messageId: 'm2',
    messageIndex: 12,
    role: 'user',
    createdAt: '2026-12-10T13:00:00Z',
    matchSource: 'attachment',
    attachment: { fileName: 'runbook.pdf', groupId: 'g1' },
    snippet: 'Follow deploy recovery steps',
    matchRanges: [{ start: 7, end: 13 }],
  },
]

test('renders message and attachment hits with <mark>, indexing notice, and Load more', async () => {
  const container = dom.document.createElement('div')
  const opened: string[] = []
  let loadedMore = 0

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(MessageSearchResults, {
        listId: 'list',
        hits,
        first: 0,
        selectedIndex: 0,
        query: 'deploy',
        loadingMore: false,
        hasMore: true,
        indexingPending: true,
        onSelect: () => {},
        onOpen: (hit, at) => opened.push(`${hit.messageId}@${at}`),
        onLoadMore: () => {
          loadedMore += 1
        },
      }),
    ),
  )

  const text = container.textContent ?? ''
  const marks = [...container.querySelectorAll('mark')]

  assert.ok(text.includes('Messages'))
  assert.ok(text.includes('Indexing older messages…'))
  assert.ok(text.includes('Message match in runbook.pdf'))
  assert.deepEqual(
    marks.map((m) => m.textContent),
    ['deploy', 'deploy'],
  )

  const options = [...container.querySelectorAll('[role="option"]')] as unknown as HTMLElement[]

  await act(async () => options[1]!.click())
  assert.deepEqual(opened, ['m2@1'])

  const moreBtn = [...container.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('Load more'),
  ) as unknown as HTMLElement

  await act(async () => moreBtn.click())
  assert.equal(loadedMore, 1)
  await act(() => root.unmount())
})
