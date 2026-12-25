// While a reply arrives, the replies above it must not be drawn again: in a long conversation
// that held each piece of text back for seconds (MEP-1984).
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Message, Tab } from '../../components/agent/panel/model'
import type { ReplyQuestion } from '../../components/agent/panel/replyTarget'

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

const drawn = new Map<string, number>()
const actions = await import('../../components/agent/panel/messageActions')

// The row under each reply, drawn exactly when its reply is.
await mock.module('../../components/agent/panel/messageActions', () => ({
  ...actions,
  AssistantMessageActions: ({ text }: { text: string }) => {
    drawn.set(text, (drawn.get(text) ?? 0) + 1)

    return null
  },
}))

const { createRoot } = await import('react-dom/client')
const { ConversationMessageList } =
  await import('../../components/agent/panel/conversationMessageList')
const { ConnectCardContext } = await import('../../components/agent/panel/connectCardContext')

const reply = (id: string, text: string, ...before: Message['parts']): Message => ({
  id,
  role: 'assistant',
  createdAt: 1,
  parts: [...before, { type: 'text', text }],
})
const ask = (id: string): Message => ({
  id,
  role: 'user',
  createdAt: 1,
  parts: [{ type: 'text', text: 'Next' }],
})
const history = [
  ask('u1'),
  reply('a1', 'Old reply'),
  ask('u2'),
  reply('a2', 'Old proposal', {
    type: 'tool',
    toolCallId: 'grant',
    toolName: 'propose_permission_grant',
    state: 'output-available',
    input: {},
    output: 'ok',
  }),
  ask('u3'),
]
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const noop = () => {}
let unmount = noop

function conversation() {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  unmount = () => act(() => root.unmount())

  return async (last: string, running: boolean, questions?: ReplyQuestion[]) => {
    const messages = [...history, reply('a3', last)]
    const runtimeState = {
      schemaVersion: 2,
      state: running ? 'active' : 'idle',
      phase: running ? 'model' : 'idle',
      epoch: 'e',
      actions: { send: !running, cancel: running, steer: false },
    }
    const tab = {
      id: 't1',
      sessionId: 's1',
      title: 'Long',
      messages,
      streaming: running,
      error: null,
      credentialAccess: {},
      runtimeState,
    } as unknown as Tab
    const list = createElement(ConversationMessageList, {
      tab,
      teamId: 'team-1',
      lastMsg: messages.at(-1),
      now: 0,
      statusLabel: null,
      hasEarlier: false,
      captureEarlierAnchor: noop,
      isTeamAdmin: true,
      onRequestFeedbackComment: noop,
      onWaitingCardDrawn: noop,
    })

    // The panel hands the cards a new value every time it draws, as here.
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(
            ConnectCardContext.Provider,
            { value: { send: () => true, openQuestions: questions } },
            list,
          ),
        ),
      ),
    )
  }
}

afterEach(() => {
  unmount()
  document.body.innerHTML = ''
  drawn.clear()
})

test('text arriving in the last reply draws no earlier one', async () => {
  const show = conversation()

  await show('H', true)
  const before = drawn.get('Old reply')

  assert.ok(before)
  for (const text of ['He', 'Hel', 'Hell', 'Hello']) await show(text, true)
  assert.equal(drawn.get('Old reply'), before)
})

test('a turn starting or ending draws only the replies whose cards it unlocks', async () => {
  const show = conversation()

  await show('Hello', true)
  const [plain, proposal] = [drawn.get('Old reply'), drawn.get('Old proposal')]

  assert.ok(plain && proposal)
  await show('Hello', false)
  assert.equal(drawn.get('Old reply'), plain)
  assert.ok(drawn.get('Old proposal')! > proposal, 'its approval opens with the turn over')
})

test('a question opening or closing still reaches every reply', async () => {
  const show = conversation()

  await show('Hello', false)
  const before = drawn.get('Old reply')!

  await show('Hello', false, [{ id: 'q1', question: 'Publish now?' } as ReplyQuestion])
  assert.ok(drawn.get('Old reply')! > before)
})
