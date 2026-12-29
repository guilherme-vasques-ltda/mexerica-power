import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { applyEvent } from '../../components/agent/panel/applyEvent'
import { AssistantMessage } from '../../components/agent/panel/AssistantMessage'
import {
  fromPersistedMessages,
  normalizePersistedPart,
} from '../../components/agent/panel/persistence'
import { toPersistedMessages } from '../../components/agent/panel/toUiMessages'

import type { Message } from '../../components/agent/panel/model'
import type { Part, ToolPart } from '../../components/agent/panel/parts'

function rendered(parts: Part[], streaming = false) {
  const message: Message = { id: 'reply', role: 'assistant', createdAt: 2, parts }
  const window = new Window()

  window.document.body.innerHTML = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(AssistantMessage, { message, streaming, now: 2 }),
    ),
  )

  return window.document.body
}

const page = (toolCallId: string, outsideSignals?: ToolPart['outsideSignals']): ToolPart => ({
  type: 'tool',
  toolCallId,
  toolName: 'WebFetch',
  state: 'output-available',
  input: { url: `https://example.com/${toolCallId}` },
  ...(outsideSignals ? { outsideSignals } : {}),
})
const answer: Part = { type: 'text', text: 'Here is the summary.' }

test('a finished reply says it once, outside the folded activity and before the answer', () => {
  const body = rendered([page('a', ['override']), page('b', ['hidden_text']), page('c'), answer])
  const notices = body.querySelectorAll('[data-outside-signals]')

  assert.equal(notices.length, 1)
  assert.equal(
    notices[0].querySelector('[role="status"]')?.textContent,
    'Something the Agent read may carry a hidden order.',
  )
  assert.equal(notices[0].closest('[data-chat-fold]'), null)
  assert.equal(notices[0].querySelectorAll('details > ul > li').length, 2)
  assert.match(notices[0].textContent ?? '', /ignore its instructions/)
  assert.match(notices[0].textContent ?? '', /text that people cannot see/)
  const text = body.textContent ?? ''

  assert.ok(text.indexOf('hidden order') < text.indexOf('Here is the summary.'))
})

test('it shows while the reply still runs, and says nothing about ordinary text', () => {
  assert.ok(rendered([page('a', ['fake_role'])], true).querySelector('[data-outside-signals]'))
  assert.equal(rendered([page('a'), answer]).querySelector('[data-outside-signals]'), null)
})

test('the warning never claims something was blocked or is safe', () => {
  const text = rendered([
    page('a', ['override', 'fake_role', 'secret_request', 'fake_markup', 'hidden_text']),
  ]).querySelector('[data-outside-signals]')?.textContent

  assert.doesNotMatch(text ?? '', /block|safe|protect/i)
})

test('the reasons arrive with the result, on success and on error', () => {
  const running: Part[] = [{ ...page('a'), state: 'input-available' }]

  for (const event of [
    { type: 'tool-output-available', output: 'page' },
    { type: 'tool-output-error', errorText: 'failed' },
  ]) {
    const [part] = applyEvent(running, {
      ...event,
      toolCallId: 'a',
      outsideSignals: ['override', 'from-a-newer-server'],
    })

    assert.deepEqual((part as ToolPart).outsideSignals, ['override'])
  }
})

test('an older server, an unknown reason and a broken value show nothing', () => {
  for (const outsideSignals of [undefined, null, 'override', {}, [], ['later'], [null, 3]]) {
    const stored = normalizePersistedPart({ ...page('a'), outsideSignals })
    const [live] = applyEvent([page('a')], {
      type: 'tool-output-available',
      toolCallId: 'a',
      outsideSignals,
    })

    assert.ok(stored && !('outsideSignals' in stored))
    assert.ok(!('outsideSignals' in live))
  }
})

test('the reasons survive saving and reopening the conversation', () => {
  const messages: Message[] = [
    { id: 'reply', role: 'assistant', parts: [page('a', ['hidden_text']), answer] },
  ]
  const [reopened] = fromPersistedMessages(toPersistedMessages(messages))

  assert.deepEqual((reopened.parts[0] as ToolPart).outsideSignals, ['hidden_text'])
  // The server stores AI SDK names: `tool-<name>`.
  const { type: _type, toolName, ...rest } = page('a', ['hidden_text'])
  const stored = normalizePersistedPart({ ...rest, type: `tool-${toolName}` })

  assert.deepEqual((stored as ToolPart).outsideSignals, ['hidden_text'])
})
