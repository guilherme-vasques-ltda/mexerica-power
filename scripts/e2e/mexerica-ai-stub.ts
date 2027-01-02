// Mexerica: answers for the gateway behind IA do Mexerica inside the backend, and logs each request.
// E2E_STEPS[...] in a message is what the model does, one entry per tool result after it.
import { appendFileSync } from 'node:fs'

import { GATEWAY_URL, nextStep } from './mexerica-ai-steps.ts'
import './openrouter-stub.ts'

import type { Step } from './mexerica-ai-steps.ts'

type Message = { role: string; content?: unknown }

const realFetch = globalThis.fetch

type Body = { messages: Message[]; tools?: unknown[]; stream?: boolean }

/** Pi's own summary of a long conversation: no tools, and what the steps are in is quoted. */
const summarizes = ({ messages, tools }: Body) =>
  !tools?.length && /summar/iu.test(JSON.stringify(messages[0]))

async function answer(body: Body): Promise<Response> {
  const step: Step = summarizes(body) ? { text: 'PI-SUMMARY' } : nextStep(body.messages)

  if (step.delayMs) await new Promise((done) => setTimeout(done, step.delayMs))
  if (step.status)
    return Response.json({ error: { message: 'E2E provider error' } }, { status: step.status })
  const [prompt, cached, output] = step.usage ?? [100, 0, 10]
  const usage = {
    prompt_tokens: prompt,
    completion_tokens: output,
    total_tokens: prompt + output,
    ...(cached ? { prompt_tokens_details: { cached_tokens: cached } } : {}),
  }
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
  const headers = { 'content-type': 'text/event-stream' }

  if (step.cut) {
    const half = new TextEncoder().encode(`${chunks[0]}\n\n`)

    return new Response(
      new ReadableStream({
        start: (stream) => stream.enqueue(half),
        pull: async (stream) => {
          await new Promise((done) => setTimeout(done, 500))
          stream.error(new Error('E2E connection closed'))
        },
      }),
      { headers },
    )
  }

  if (step.slowMs && step.text) {
    const words = step.text.split(' ')
    const line = (delta: unknown) =>
      new TextEncoder().encode(
        `data: ${JSON.stringify({ ...head, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`,
      )
    let n = 0

    return new Response(
      new ReadableStream({
        pull: async (stream) => {
          if (n < words.length) {
            stream.enqueue(line({ role: 'assistant', content: `${words[n++]} ` }))
            await new Promise((done) => setTimeout(done, step.slowMs))

            return
          }
          stream.enqueue(
            new TextEncoder().encode([...chunks.slice(1), 'data: [DONE]', ''].join('\n\n')),
          )
          stream.close()
        },
      }),
      { headers },
    )
  }

  return new Response([...chunks, 'data: [DONE]', ''].join('\n\n'), { headers })
}

globalThis.fetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)

    if (!url.startsWith(GATEWAY_URL)) return realFetch(input, init)
    const body = String(init?.body)

    appendFileSync(process.env.MEXERICA_E2E_AI_LOG ?? '/dev/null', `${body}\n`)

    return answer(JSON.parse(body) as Body)
  },
  { preconnect: realFetch.preconnect },
)
