// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'
import type { BotGuestChat } from '../../api/bot-directory-types'

const user = { id: 'u1', name: 'Alice', email: 'a@x.dev', avatarURL: '' }
let failed = false
let publicBots = true
let asked = 0
let chats: BotGuestChat[] = []

mock.module('../Modal', () => ({ Modal: ({ children }: { children: ReactNode }) => children }))

mock.module('../../mexerica/guest-bot/usePublicBots', () => ({ usePublicBots: () => publicBots }))

mock.module('../../lib/query/team', () => ({
  botGuestChatsQuery: (teamId: string, botId: string) => ({
    queryKey: ['guest-chats', teamId, botId],
    retry: false,
    queryFn: () => {
      asked += 1

      return failed ? Promise.reject(new Error('offline')) : Promise.resolve(chats)
    },
  }),
  botGuestChatQuery: (teamId: string, botId: string, chatId: string) => ({
    queryKey: ['guest-chat', teamId, botId, chatId],
    queryFn: () => Promise.resolve([]),
  }),
}))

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

const { createRoot } = await import('react-dom/client')
const { BotGuestChatsSection } = await import('./BotGuestChatsSection')

async function render(owned: boolean, openHistory = false) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient()

  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(BotGuestChatsSection, { teamId: 'team', bot: 'bot', owned }),
      ),
    )
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

  if (openHistory) await act(async () => container.querySelector('button')!.click())
  const text = container.textContent ?? ''

  await act(() => root.unmount())
  client.clear()

  return text
}

test('shows teammates’ chats to the owner, group chats by title', async () => {
  chats = [
    {
      sessionId: 'c1',
      group: false,
      title: '',
      user,
      lastActiveAt: '2026-01-01T00:00:00Z',
      archived: false,
    },
    {
      sessionId: 'c2',
      group: true,
      title: 'Launch room',
      user,
      lastActiveAt: '2026-01-01T00:00:00Z',
      archived: false,
    },
  ]
  const text = await render(true)

  assert.ok(text.includes('Alice'))
  assert.ok(text.includes('Launch room'))
})

test('stays hidden for a non-owner and when there are no chats', async () => {
  assert.equal(await render(false), '')
  chats = []
  assert.equal(await render(true), '')
})

test('read-only history names both a closed interval and the current one', async () => {
  chats = [
    {
      sessionId: 'c',
      group: false,
      title: '',
      user,
      lastActiveAt: '2026-01-01T00:00:00Z',
      archived: false,
      participation: [
        { from: '2024-04-15T00:00:00Z', to: '2025-05-12T00:00:00Z' },
        { from: '2026-06-01T00:00:00Z' },
      ],
    },
  ]
  assert.match(await render(true, true), /History.*2024.*2025.*2026.*Now/)
})

test('a failed list of guest chats is distinct from an empty history', async () => {
  failed = true
  try {
    assert.match(await render(true), /Could not load conversations.*Retry/)
  } finally {
    failed = false
  }
})

test('with public Bots off, the refused list is not asked for and shows no error', async () => {
  publicBots = false
  failed = true
  asked = 0
  try {
    assert.equal(await render(true), '')
    assert.equal(asked, 0)
  } finally {
    publicBots = true
    failed = false
  }
})
