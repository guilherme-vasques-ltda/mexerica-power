import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

let runtime: { id: string; label: string; provider: string } | null = null
const imported: unknown[] = []

mock.module('../../components/agent/panel/useNewConversationRuntime', () => ({
  useNewConversationRuntime: () => ({
    newConversationRuntime: runtime,
    runtimeInstancesLoading: false,
  }),
}))

const { ContinueSessions } = await import('./ContinueSessions')
const { createRoot } = await import('react-dom/client')
const session = (source: string, title: string, updatedAt: string) => ({
  id: title,
  source,
  path: title,
  title,
  subtitle: '~/site',
  updatedAt,
})
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function show(found: Record<string, unknown[]>, opened: string[] = []) {
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      listLocalAgentSessions: async (source: string) => found[source] ?? [],
      agentImportLocalSession: async (args: unknown) => {
        imported.push(args)

        return { sessionId: 'new', title: 'T', messageCount: 2, dropped: 0, children: 0, failed: 0 }
      },
    },
  })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ContinueSessions, {
          teamId: 'team',
          shown: true,
          onOpen: (id: string) => opened.push(id),
        }),
      ),
    ),
  )
  await settle()

  return () => act(() => root.unmount())
}

const buttons = () => [...dom.document.querySelectorAll('button')]
const press = async (text: string) => {
  await act(() =>
    buttons()
      .find((button) => button.textContent.includes(text))
      ?.click(),
  )
  await settle()
}

test('nothing shows on a computer with no such conversations', async () => {
  const close = await show({})

  assert.equal(buttons().length, 0)
  await close()
})

test('the newest comes first, and choosing one continues it on the chosen AI', async () => {
  runtime = { id: 'r1', label: 'Mex', provider: 'codex' }
  const opened: string[] = []
  const close = await show(
    {
      'claude-code': [session('claude-code', 'Old plan', '2026-12-01T00:00:00Z')],
      codex: [session('codex', 'New fix', '2026-12-30T00:00:00Z')],
    },
    opened,
  )

  await press('Continue a conversation from')
  const rows = [...dom.document.querySelectorAll('li')].map((row) => row.textContent)

  assert.match(rows[0] ?? '', /New fix.*Codex/)
  assert.match(rows[1] ?? '', /Old plan.*Claude Code/)
  await press('New fix')
  assert.deepEqual(imported, [
    {
      source: 'codex',
      id: 'New fix',
      teamId: 'team',
      runtimeId: 'r1',
      agentRuntime: 'codex',
      withChildren: undefined,
    },
  ])
  assert.deepEqual(opened, ['new'])
  await close()
})

test('with no AI connected it says so and nothing can be chosen', async () => {
  runtime = null
  const close = await show({ codex: [session('codex', 'New fix', '2026-12-30T00:00:00Z')] })

  await press('Continue a conversation from')
  assert.match(dom.document.body.textContent, /Connect your AI first/)
  assert.equal(buttons().find((button) => button.textContent.includes('New fix'))?.disabled, true)
  await close()
})
