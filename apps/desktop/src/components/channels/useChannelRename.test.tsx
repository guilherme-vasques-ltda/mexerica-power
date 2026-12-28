import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

let name = 'Pip'
let reads = 0

mock.module('../../api.ts', () => ({
  api: {
    agentGetConversation: async () => {
      reads++

      return { messageCount: 1, title: 'Group', messages: [] }
    },
    agentListChannelAgents: async () => ({ agents: [{ sessionId: 'bot-1', title: name }] }),
  },
}))
mock.module('../../lib/chatSwitchTiming.ts', () => ({ useChatSwitchShown: () => undefined }))
const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

Reflect.set(dom, 'api', {
  onAgentChanges: () => () => undefined,
  agentFollowChanges: async () => undefined,
})

const { createRoot } = await import('react-dom/client')
const { createQueryClient } = await import('../../lib/query/client.ts')
const { announceChatTitle } = await import('../../lib/chatTitleEvents.ts')
const { useChannel } = await import('./useChannel.ts')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

function Names() {
  return <p>{useChannel('team-1', 'group-1').agents.map((agent) => agent.title)}</p>
}

test('a group chat shows the new name of a Bot in it, and ignores any other rename', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const client = createQueryClient()

  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Names />
      </QueryClientProvider>,
    ),
  )
  await settle()
  assert.equal(container.textContent, 'Pip')
  const before = reads

  name = 'Pipoca'
  await act(async () =>
    announceChatTitle({ sessionId: 'elsewhere', teamId: 'team-1', title: 'Other' }),
  )
  await act(async () =>
    announceChatTitle({ sessionId: 'bot-1', teamId: 'team-2', title: 'Pipoca' }),
  )
  await settle()
  assert.equal(reads, before)
  await act(async () =>
    announceChatTitle({ sessionId: 'bot-1', teamId: 'team-1', title: 'Pipoca' }),
  )
  await settle()
  assert.equal(container.textContent, 'Pipoca')
  await act(() => root.unmount())
  client.clear()
})
