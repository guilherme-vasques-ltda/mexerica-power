import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { AssistantMessage } from '../../components/agent/panel/AssistantMessage'

import type { Message } from '../../components/agent/panel/model'

function rendered(parts: Message['parts'], streaming: boolean) {
  const message: Message = { id: 'reply', role: 'assistant', createdAt: 2, parts }
  const window = new Window()

  window.document.body.innerHTML = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(AssistantMessage, { message, streaming, now: 2 }),
    ),
  )

  return window.document.querySelector('[role="status"]')?.textContent ?? null
}

const denied = {
  type: 'tool' as const,
  toolCallId: 'command',
  toolName: 'Bash',
  state: 'output-error' as const,
  input: { command: 'ls /private' },
  errorText: 'Permission denied',
}

test('a finished turn that ended silent on a refused tool says the engine stopped', () => {
  const line = rendered([denied], false)

  assert.ok(line?.startsWith('The engine stopped after a tool was denied ('), String(line))
  assert.ok(line?.endsWith('Ask again in another way, or allow the tool when it asks.'))
})

test('nothing is said while the turn still runs, or when the engine answered after', () => {
  assert.equal(rendered([denied], true), null)
  assert.equal(
    rendered([denied, { type: 'text', text: 'It was refused, so here is…' }], false),
    null,
  )
})
