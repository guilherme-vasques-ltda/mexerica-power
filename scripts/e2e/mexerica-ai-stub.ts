// Mexerica: the gateway behind IA do Mexerica, answered inside the backend, so nothing is spent and
// every request the real routes forward can be read back (MEXERICA_E2E_AI_LOG, one body per line).
// A message carrying E2E_STEPS[...] says what the model does: one entry per request, by how many
// tool results came after that message.
import { appendFileSync } from 'node:fs'

import { GATEWAY_URL } from './mexerica-ai-steps.ts'
import './openrouter-stub.ts'

import type { Step } from './mexerica-ai-steps.ts'

type Message = { role: string; content?: unknown }

const realFetch = globalThis.fetch

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part: { text?: string }) => part.text ?? '').join('\n')
      : ''

function stepFor(messages: Message[]): Step {
  const asked = messages.findLastIndex(({ role }) => role === 'user')
  const steps = /E2E_STEPS(\[.*\])E2E_END/su.exec(textOf(messages[asked]?.content))?.[1]

  if (!steps) return { text: 'ok' }
  const done = messages.slice(asked).filter(({ role }) => role === 'tool').length

  return (JSON.parse(steps) as Step[])[done] ?? { text: 'ok' }
}

function answer(body: { messages: Message[]; stream?: boolean }): Response {
  const step = stepFor(body.messages)
  const usage = { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 }
  const message = step.tool
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: `call_${crypto.randomUUID().replaceAll('-', '')}`,
            type: 'function',
            function: { name: step.tool, arguments: JSON.stringify(step.args ?? {}) },
          },
        ],
      }
    : { role: 'assistant', content: step.text }
  const reason = step.tool ? 'tool_calls' : 'stop'
  const head = { id: 'e2e', created: 1, model: 'e2e' }

  if (!body.stream)
    return Response.json({
      ...head,
      object: 'chat.completion',
      choices: [{ index: 0, message, finish_reason: reason }],
      usage,
    })
  const chunks = [
    { choices: [{ index: 0, delta: message, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: reason }] },
    { choices: [], usage },
  ].map(
    (chunk) => `data: ${JSON.stringify({ ...head, object: 'chat.completion.chunk', ...chunk })}`,
  )

  return new Response([...chunks, 'data: [DONE]', ''].join('\n\n'), {
    headers: { 'content-type': 'text/event-stream' },
  })
}

globalThis.fetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)

    if (!url.startsWith(GATEWAY_URL)) return realFetch(input, init)
    const body = String(init?.body)

    appendFileSync(process.env.MEXERICA_E2E_AI_LOG ?? '/dev/null', `${body}\n`)

    return Promise.resolve(answer(JSON.parse(body) as { messages: Message[] }))
  },
  { preconnect: realFetch.preconnect },
)
