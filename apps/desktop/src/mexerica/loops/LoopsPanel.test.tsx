import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

dom.localStorage.setItem('nuphos.locale', 'pt-BR')
const { LoopsPanel } = await import('./LoopsPanel')
const { loopKeys } = await import('./queries')
const { startClockPreference } = await import('../clock-format/preference')
const { createRoot } = await import('react-dom/client')

test('a removed Loop uses the singular label and times follow live clock changes', async () => {
  let change: (format: '12h' | '24h') => void = () => {}

  Object.assign(dom, {
    api: {
      clock: {
        get: async () => ({ format: '24h', system: 'h12' }),
        subscribe: (listener: typeof change) => {
          change = listener

          return () => {}
        },
      },
    },
  })
  const stop = startClockPreference('pt-BR')
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  const at = new Date(2026, 0, 2, 22, 53).toISOString()
  const loop = {
    sessionId: 'bot',
    reason: 'Loop',
    check: 'test',
    checks: 0,
    maxChecks: 1,
    deadlineAt: at,
    tokensWeek: 0,
  }

  client.setQueryData(loopKeys.list('team', 'user'), {
    loops: [
      { ...loop, id: '1', status: 'active', nextCheckAt: at },
      { ...loop, id: '2', status: 'cancelled', nextCheckAt: null },
    ],
    tokensWeek: 0,
  })
  const root = createRoot(document.body)

  try {
    await act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(LoopsPanel, {
            teamId: 'team',
            userId: 'user',
            botName: () => undefined,
            onOpenConversation: () => undefined,
          }),
        ),
      ),
    )
    assert.match(document.body.textContent ?? '', /Removido/)
    assert.doesNotMatch(document.body.textContent ?? '', /Excluídas/)
    assert.match(document.body.textContent ?? '', /22:53/)
    await act(() => change('12h'))
    assert.match(document.body.textContent ?? '', /10:53/)
    assert.doesNotMatch(document.body.textContent ?? '', /22:53/)
  } finally {
    await act(() => root.unmount())
    client.clear()
    stop()
  }
})
