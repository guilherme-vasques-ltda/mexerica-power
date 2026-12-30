import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Message, Tab } from './model'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy({}, { get: () => async () => ({ groups: [] }) }),
})

const { createRoot } = await import('react-dom/client')
const { ConversationMessageList } = await import('./conversationMessageList')

afterEach(() => {
  document.body.innerHTML = ''
})

const plan = (statuses: string[]) => ({
  type: 'tool' as const,
  toolCallId: `plan-${statuses.join('')}`,
  toolName: 'TodoWrite',
  state: 'output-available' as const,
  input: { todos: statuses.map((status, i) => ({ content: `Passo ${String(i + 1)}`, status })) },
  output: 'ok',
})

const messages: Message[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Faça o relatório' }] },
  { id: 'a1', role: 'assistant', parts: [plan(['pending', 'pending'])] },
  {
    id: 'a2',
    role: 'assistant',
    parts: [plan(['completed', 'in_progress']), { type: 'text', text: 'Pronto.' }],
  },
  { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Obrigado' }] },
  { id: 'a3', role: 'assistant', parts: [{ type: 'text', text: 'De nada.' }] },
]

async function render(running: boolean, list: Message[]) {
  const tab = {
    id: 't1',
    sessionId: 's1',
    title: 'Relatório',
    messages: list,
    streaming: running,
    connected: true,
    streamId: null,
    streamStartedAt: null,
    error: null,
    credentialAccess: {},
    readOnly: true,
    runtimeState: {
      schemaVersion: 2,
      state: running ? 'active' : 'idle',
      phase: running ? 'model' : 'idle',
      epoch: 'e',
      providerEpoch: 'p',
    },
  } as unknown as Tab
  const container = document.createElement('div')

  document.body.append(container)
  await act(async () =>
    createRoot(container).render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(ConversationMessageList, {
          tab,
          teamId: 'team-1',
          lastMsg: list.at(-1),
          now: 0,
          statusLabel: null,
          hasEarlier: false,
          captureEarlierAnchor: () => {},
          isTeamAdmin: false,
          onRequestFeedbackComment: () => {},
        }),
      ),
    ),
  )

  return container
}

test('a finished turn shows its last checklist once, under its last answer only', async () => {
  const container = await render(false, messages)
  const lines = [...container.querySelectorAll('[data-message-id]')]
    .filter((node) => node.textContent?.includes('1 of 2 steps done'))
    .map((node) => node.getAttribute('data-message-id'))

  assert.deepEqual(lines, ['a2'])
  assert.equal(container.textContent?.includes('2 steps planned'), false)
})

test('a running checklist shows progress once and an ordinary answer has no work summary', async () => {
  const running = await render(true, messages.slice(0, 3))

  const card = running.querySelector('[data-work-outcome]')
  assert.ok(card)
  assert.equal(card.closest('[data-message-id]')?.getAttribute('data-message-id'), 'a2')
  assert.match(card.textContent ?? '', /Working…/)
  assert.match(card.textContent ?? '', /1 of 2 steps done/)
  assert.equal(running.querySelector('[data-planned-line]'), null)
  const noPlan = await render(false, messages.slice(3))

  assert.equal(noPlan.querySelector('[data-work-outcome]'), null)
  assert.equal(noPlan.textContent?.includes('step'), false)
})
