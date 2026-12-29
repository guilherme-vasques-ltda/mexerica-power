import assert from 'node:assert/strict'

import { setSystemTime, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Item } from './types'
import type { AgentConversation } from '../../api'

const NOW = Date.parse('2026-11-13T10:00:00Z')

// Nothing else about the row changes when a snooze ends: not its conversation, not its runtime state.
test('a row says it waits once its question comes back from a snooze', async () => {
  const dom = new Window()

  Object.assign(globalThis, {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const { createRoot } = await import('react-dom/client')
  const { useChatItems } = await import('./use-chat-items')
  const rows: AgentConversation[] = [
    {
      sessionId: 'task',
      teamId: 'team',
      title: 'Task',
      firstMessage: 'Task',
      messageCount: 1,
      createdAt: '2026-11-13T00:00:00Z',
      lastActiveAt: '2026-11-13T00:00:00Z',
      inputRequests: [
        {
          id: 'q',
          category: 'decision',
          question: 'Ship it?',
          askedAt: '2026-11-13T00:00:00Z',
          status: 'open',
          snoozedUntil: new Date(NOW + 1000).toISOString(),
        },
      ],
    },
  ]
  let items: Item[] = []

  function Fixture(_props: { poll: number }) {
    items = useChatItems({
      agentSessions: rows,
      teamId: 'team',
      chatShown: false,
      agentSessionId: null,
    })

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const render = (poll: number) => act(() => root.render(createElement(Fixture, { poll })))

  try {
    setSystemTime(NOW)
    await render(1)
    const [snoozed] = items

    assert.notEqual(snoozed.dot, 'waiting')
    await render(2)
    assert.equal(items[0], snoozed)
    setSystemTime(NOW + 1000)
    await render(3)
    assert.equal(items[0].dot, 'waiting')
  } finally {
    await act(() => root.unmount())
    setSystemTime()
  }
})
