import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, memo, useContext } from 'react'

import type { Message, Tab } from './model'

const dom = new Window({ url: 'https://mexerica.local' })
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
const { DecisionCardsProvider } = await import('./DecisionCardsProvider')
const { AskedCardsContext, DecisionAnswersContext, WaitingAnswersContext } =
  await import('./decisionAnswers')

let drawn = 0

// Stands for every card and notice of the transcript that reads these contexts.
const Card = memo(function Card() {
  const asked = useContext(AskedCardsContext)
  const notes = useContext(WaitingAnswersContext)

  useContext(DecisionAnswersContext)
  drawn += 1

  return `${[...asked.keys()].join()} ${[...notes.values()].join()}`
})

const input = { question: 'Which photo?' }
const reply = (text: string, asks = true): Message => ({
  id: 'a1',
  role: 'assistant',
  createdAt: 1,
  parts: [
    ...(asks
      ? ([
          {
            type: 'tool',
            toolCallId: 'q1',
            toolName: 'request_user_decision',
            state: 'output-available',
            input,
          },
        ] as Message['parts'])
      : []),
    { type: 'text', text },
  ],
})

test('text arriving in a reply draws no card again; a new question or note does', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const show = (message: Message, note?: string) =>
    act(async () =>
      root.render(
        <DecisionCardsProvider
          tab={
            {
              messages: [message],
              waitingAnswers: note ? [{ requestId: 'q1', note }] : [],
            } as unknown as Tab
          }
        >
          <Card />
        </DecisionCardsProvider>,
      ),
    )

  await show(reply('Wor', false))
  await show(reply('Working', false))
  assert.equal(drawn, 1)
  await show(reply('Working'))
  assert.match(host.textContent, /q1/)
  const asked = drawn

  await show(reply('Working on it'))
  assert.equal(drawn, asked)
  for (const note of ['Sending', 'Sent']) {
    await show(reply('Working on it'), note)
    assert.match(host.textContent, new RegExp(`${note}$`))
  }
  await act(async () => root.unmount())
})
