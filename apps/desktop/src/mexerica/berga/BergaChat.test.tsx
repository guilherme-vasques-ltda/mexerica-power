import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Tab } from '../../components/agent/panel/model'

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
// Nothing here waits on the backend: every bridge call stays pending.
Object.defineProperty(dom, 'api', {
  value: new Proxy({}, { get: () => () => new Promise(() => {}) }),
})
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  value: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
})

const { Conversation } = await import('../../components/agent/panel/Conversation')
const { BergaScreenContext } = await import('./screen/context')
const { createRoot } = await import('react-dom/client')

const chat = (extra: Partial<Tab>): Tab =>
  ({
    id: 'tab',
    sessionId: 'session',
    title: 'Chat',
    messages: [
      { id: 'ask', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'Bom dia' }] },
      {
        id: 'answer',
        role: 'assistant',
        createdAt: 2,
        parts: [{ type: 'text', text: 'Bom dia! Já organizei o dia.' }],
      },
    ],
    streaming: false,
    connected: false,
    streamId: null,
    streamStartedAt: null,
    error: null,
    credentialAccess: { mode: 'all' },
    agentRuntime: 'claude-code',
    ...extra,
  }) as unknown as Tab

async function render(tab: Tab, screen = false) {
  const host = document.createElement('div')
  const root = createRoot(host)

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(
          BergaScreenContext.Provider,
          { value: screen },
          createElement(Conversation, { tab, teamId: 'team' }),
        ),
      ),
    ),
  )
  const html = host.innerHTML

  await act(async () => root.unmount())

  return html
}

const headers = (html: string) => html.match(/data-berga-speech="[^"]*"/g) ?? []

test("in Berga's chat its reply carries its face with the engine's badge and its name", async () => {
  const html = await render(chat({ berga: true }))

  assert.deepEqual(headers(html), ['data-berga-speech=""'])
  assert.match(html, />Berga</)
  assert.match(html, /data-runtime-badge/)
  assert.match(html, /mexeriquinhas\/berga\//)
})

test("while Berga answers, the line under the chat is Berga's typing line", async () => {
  const html = await render(
    chat({
      berga: true,
      streaming: true,
      messages: [{ id: 'ask', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'Oi' }] }],
    }),
  )

  assert.deepEqual(headers(html), ['data-berga-speech="typing"'])
  assert.match(html, />Berga</)
  assert.match(html, /data-runtime-badge/)
})

test("a Bot's own conversation is unchanged", async () => {
  const html = await render(chat({}))

  assert.deepEqual(headers(html), [])
  assert.doesNotMatch(html, />Berga</)
})

test("in Berga's new screen a short chat sits by the box, and an empty one stays as it was", async () => {
  assert.match(await render(chat({ berga: true }), true), /min-h-full/)
  assert.doesNotMatch(await render(chat({ berga: true, messages: [] }), true), /min-h-full/)
  assert.doesNotMatch(await render(chat({ berga: true })), /min-h-full/)
})
