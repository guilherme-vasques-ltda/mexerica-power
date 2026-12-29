import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentConversation } from '../../api/agent-types'

const notified: Record<string, unknown>[] = []

mock.module('../../api', () => ({
  api: {
    agentNotifyBotPost: async (args: Record<string, unknown>) => void notified.push(args),
  },
}))

const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { useBotPostNotifications } = await import('./use-bot-post-notifications')
const { agentSessionsQuery } = await import('./agentSessions')

test('the Inbox list only announces a new Bot post for the account and team in view', async () => {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const followed = new Set<string>()

  Object.assign(dom, {
    api: {
      apiUrlSync: () => 'https://api.example.test',
      onAgentChanges: () => () => {},
      agentFollowChanges: async (teamId: string) => void followed.add(teamId),
    },
  })
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  const Probe = () => {
    useBotPostNotifications('team')

    return null
  }
  const draw = (user: string, activitySeq: number) =>
    act(async () => {
      client.setQueryData(agentSessionsQuery('team').queryKey, [
        {
          sessionId: 'group',
          kind: 'channel',
          group: true,
          watching: true,
          title: 'Reports',
          activitySeq,
          faces: [{ name: 'Nova', id: 'bot', agent: {} }],
          lastMessage: { text: 'Ready', from: 'Nova' },
        } as AgentConversation,
      ])
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(CurrentUserContext, { value: { id: user } as never }, createElement(Probe)),
        ),
      )
    })

  try {
    await draw('one', 1)
    assert.deepEqual(notified, [])
    assert.deepEqual(
      [...followed],
      ['team'],
      'with no chat open, the push is followed all the same',
    )
    await draw('one', 2)
    await draw('one', 2)
    await draw('two', 3)
    assert.deepEqual(notified, [
      {
        activitySeq: 2,
        owner: 'one@https://api.example.test',
        title: 'Nova · Reports',
        body: 'Ready',
        sessionId: 'group',
        teamId: 'team',
      },
    ])
  } finally {
    await act(async () => root.unmount())
    client.clear()
    await dom.happyDOM.close()
  }
})
