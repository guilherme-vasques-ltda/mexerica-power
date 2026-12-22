import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Message, Tab } from './model'
import type { AgentPersistedMessage } from '../../../api'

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
const { applyEvent } = await import('./applyEvent')
const { fromPersistedMessages } = await import('./persistence')
const { PlanStrip } = await import('../../../mexerica/bot-plan/PlanStrip')
const { endedTurnPlan, liveTurnPlan } = await import('../../../mexerica/bot-plan/read')

afterEach(() => {
  document.body.innerHTML = ''
})

async function render(running: boolean, list: Message[], extra?: ReturnType<typeof createElement>) {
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
    autoResumeAttempts: 0,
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
        createElement(
          'div',
          null,
          extra,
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
    ),
  )

  return container
}

type Turn = { frames: Record<string, unknown>[]; parts: unknown[] }

// What the server's own turn test streamed and stored for two turns of one conversation,
// from ACP updates in the shape of the supported adapters.
const { turns } = JSON.parse(
  readFileSync(
    new URL('../../../../test-fixtures/bot-plan/server-turns.json', import.meta.url),
    'utf8',
  ),
) as { turns: Turn[] }
const person = (id: string, text: string): Message => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
})
const live = (turn: Turn, upTo = turn.frames.length) =>
  turn.frames.slice(0, upTo).reduce(applyEvent, [] as ReturnType<typeof applyEvent>)
const stored = (): AgentPersistedMessage[] =>
  JSON.parse(
    JSON.stringify([
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Resuma o contrato' }] },
      { id: 'a1', role: 'assistant', parts: turns[0].parts },
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Agora confira os valores' }] },
      { id: 'a2', role: 'assistant', parts: turns[1].parts },
    ]),
  ) as AgentPersistedMessage[]
const lineIds = (container: Element, text: string) =>
  [...container.querySelectorAll('[data-message-id]')]
    .filter((node) => node.textContent?.includes(text))
    .map((node) => node.getAttribute('data-message-id'))

test('the strip follows the list as the server streams it, turn after turn', async () => {
  const firstPlan = turns[1].frames.findIndex((frame) => frame.type === 'tool-output-available') + 1
  const midway: Message[] = [
    person('u1', 'Agora confira os valores'),
    { id: 'a2', role: 'assistant', parts: live(turns[1], firstPlan) },
  ]
  const items = liveTurnPlan(midway)

  assert.equal(items?.length, 4)
  const strip = await render(true, midway, createElement(PlanStrip, { items: items ?? [] }))

  assert.match(strip.textContent ?? '', /Step 1 of 4/)
  const later: Message[] = [midway[0], { id: 'a2', role: 'assistant', parts: live(turns[1]) }]

  assert.deepEqual(
    liveTurnPlan(later)?.map((item) => item.status),
    ['completed', 'in_progress', 'pending', 'dropped'],
  )
})

test('the turn ends with its last list once, and a reload with history shows the same', async () => {
  const streamed: Message[] = [
    person('u1', 'Resuma o contrato'),
    { id: 'a1', role: 'assistant', parts: live(turns[0]) },
    person('u2', 'Agora confira os valores'),
    { id: 'a2', role: 'assistant', parts: live(turns[1]) },
  ]
  const reloaded = fromPersistedMessages(stored())

  for (const list of [streamed, reloaded]) {
    const container = await render(false, list)

    assert.deepEqual(lineIds(container, '2 steps done'), ['a1'])
    assert.deepEqual(lineIds(container, '1 of 3 steps done'), ['a2'])
    assert.deepEqual(
      endedTurnPlan(list, 'a2')?.map((item) => item.text),
      [
        'Conferir os valores',
        '[•••]',
        'Chamar a API com [REDACTED:api-key]',
        'Pedir a senha ao Rui',
      ],
    )
  }
})

test('no secret reaches the stored turn, the stream or the screen', async () => {
  const everything = JSON.stringify(turns)
  const container = await render(false, fromPersistedMessages(stored()))

  for (const secret of ['hunter2', 'abc123token', 'sk-a1B2c3D4e5']) {
    assert.equal(everything.includes(secret), false, secret)
    assert.equal(container.textContent?.includes(secret), false, secret)
  }
})
