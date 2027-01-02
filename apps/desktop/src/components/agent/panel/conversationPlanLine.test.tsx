import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { startAutonomousTurn } from './autonomousTurn'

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

async function render(running: boolean, list: Message[], sessionId = 's1', autonomous = false) {
  let tab = {
    id: sessionId,
    sessionId,
    title: 'Relatório',
    messages: list,
    streaming: running,
    connected: true,
    streamId: autonomous
      ? 'stream-for-autonomous-turn'
      : running
        ? (list.at(-1)?.id ?? null)
        : null,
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
  const reply = list.at(-1)

  if (autonomous && reply) {
    tab = startAutonomousTurn({ ...tab, messages: list.slice(0, -1) }, tab.streamId ?? '', reply.id)
    tab.messages = tab.messages.map((message) =>
      message.id === reply.id ? { ...message, parts: reply.parts } : message,
    )
  }
  const container = document.createElement('div')

  document.body.append(container)
  await act(async () =>
    createRoot(container).render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(ConversationMessageList, {
          tab,
          visible: true,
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

test('the turn that is still running has no line yet, and a turn without a list never has one', async () => {
  const running = await render(true, messages.slice(0, 3))

  assert.equal(running.textContent?.includes('steps done'), false)
  const noPlan = await render(false, messages.slice(3))

  assert.equal(noPlan.textContent?.includes('step'), false)
})

test('browser summaries remain in the replies that navigated, even when a later reply arrives', async () => {
  const browserPart = (id: string, managed = false): Message['parts'][number] => ({
    type: 'tool',
    toolCallId: `nuphos-${id}`,
    toolName: 'local_browser',
    state: 'output-available',
    input: { action: 'open', ...(managed ? { mode: 'managed' } : {}) },
    output: managed ? { mode: 'managed', finished: true, domain: 'example.org' } : { ok: true },
  })
  const list: Message[] = [
    messages[0],
    { id: 'browser-a', role: 'assistant', parts: [browserPart('a')] },
    messages[2],
    messages[3],
    { id: 'browser-b', role: 'assistant', parts: [browserPart('b', true)] },
    messages[4],
  ]
  const container = await render(false, list)
  const summaries = [...container.querySelectorAll('[data-message-id]')]
    .filter((node) => node.textContent?.includes('Agent browserCompleted'))
    .map((node) => node.getAttribute('data-message-id'))

  assert.deepEqual(summaries, ['browser-a', 'browser-b'])
})

test('two open conversations keep their browser cards on their own active reply', async () => {
  const prompt: Message = {
    id: 'question',
    role: 'user',
    parts: [{ type: 'text', text: 'Read a page' }],
  }
  const reply = (domain: string, id = 'active-reply'): Message => ({
    id,
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolCallId: `nuphos-${id}`,
        toolName: 'local_browser',
        state: 'output-available',
        input: { action: 'open', mode: 'managed' },
        output: { mode: 'managed', finished: true, domain, tab: 1 },
      },
    ],
  })
  const a = await render(
    true,
    [reply('old-a.example', 'old-reply'), prompt, reply('first.example')],
    'first',
  )
  const b = await render(
    true,
    [reply('old-b.example', 'old-reply'), prompt, reply('second.example')],
    'second',
    true,
  )

  for (const [view, own, other] of [
    [a, 'first.example', 'second.example'],
    [b, 'second.example', 'first.example'],
  ] as const) {
    assert.ok(view.querySelector('[data-message-id="active-reply"]')?.textContent?.includes(own))
    assert.ok(!view.querySelector('[data-message-id="old-reply"]')?.textContent?.includes(own))
    assert.ok(!view.textContent?.includes(other))
    assert.ok(!view.textContent?.includes('Take over'))
  }
})
