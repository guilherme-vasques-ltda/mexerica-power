// Mexerica: an AI service on this computer, for the connections made with a key. It answers the
// OpenAI, Anthropic and Gemini formats, takes only the keys it knows, and keeps what it was asked.
import { createServer } from 'node:http'

import { nextStep } from './mexerica-ai-steps.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

type Json = Record<string, any>
export type Asked = { format: string; key: string; model: string; body: Json }

const id = () => `call_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`

function sendEvents(response: ServerResponse, events: [name: string | undefined, data: Json][]) {
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const [name, data] of events)
    response.write(`${name ? 'event: ' + name + '\n' : ''}data: ${JSON.stringify(data)}\n\n`)
}

function openai(response: ServerResponse, body: Json, step: Step) {
  const [prompt, cached, output] = step.usage ?? [100, 0, 10]
  const head = { id: 'e2e', object: 'chat.completion.chunk', created: 1, model: body.model }
  const call = { name: step.tool, arguments: JSON.stringify(step.args ?? {}) }
  const delta = step.tool
    ? { role: 'assistant', tool_calls: [{ index: 0, id: id(), type: 'function', function: call }] }
    : { role: 'assistant', content: step.text }
  const finish_reason = step.tool ? 'tool_calls' : 'stop'

  sendEvents(response, [
    [undefined, { ...head, choices: [{ index: 0, delta, finish_reason: null }] }],
    [undefined, { ...head, choices: [{ index: 0, delta: {}, finish_reason }] }],
    [
      undefined,
      {
        ...head,
        choices: [],
        usage: {
          prompt_tokens: prompt,
          completion_tokens: output,
          total_tokens: prompt + output,
          prompt_tokens_details: { cached_tokens: cached },
        },
      },
    ],
  ])
  response.end('data: [DONE]\n\n')
}

function anthropic(response: ServerResponse, body: Json, step: Step) {
  const [prompt, cached, output] = step.usage ?? [100, 0, 10]
  const block = step.tool
    ? { type: 'tool_use', id: id(), name: step.tool, input: {} }
    : { type: 'text', text: '' }
  const delta = step.tool
    ? { type: 'input_json_delta', partial_json: JSON.stringify(step.args ?? {}) }
    : { type: 'text_delta', text: step.text }
  const events: Json[] = [
    {
      type: 'message_start',
      message: {
        id: 'e2e',
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [],
        usage: {
          input_tokens: prompt - cached,
          cache_read_input_tokens: cached,
          cache_creation_input_tokens: 0,
          output_tokens: 1,
        },
      },
    },
    { type: 'content_block_start', index: 0, content_block: block },
    { type: 'content_block_delta', index: 0, delta },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: step.tool ? 'tool_use' : 'end_turn' },
      usage: { output_tokens: output },
    },
    { type: 'message_stop' },
  ]

  sendEvents(
    response,
    events.map((event) => [String(event.type), event]),
  )
  response.end()
}

function gemini(response: ServerResponse, _body: Json, step: Step) {
  const [prompt, cached, output] = step.usage ?? [100, 0, 10]
  const part = step.tool
    ? { functionCall: { name: step.tool, args: step.args ?? {} } }
    : { text: step.text }

  sendEvents(response, [
    [
      undefined,
      {
        candidates: [{ content: { role: 'model', parts: [part] }, finishReason: 'STOP' }],
        usageMetadata: {
          promptTokenCount: prompt,
          cachedContentTokenCount: cached,
          candidatesTokenCount: output,
          totalTokenCount: prompt + output,
        },
      },
    ],
  ])
  response.end()
}

/** The step each format's history asks for: a tool's result has its own shape in each. */
const stepIn: Record<string, (body: Json) => Step> = {
  openai: ({ messages }) => nextStep(messages),
  claude: ({ messages, system }) =>
    nextStep([{ role: 'system', content: system }, ...messages], ({ role, content }) =>
      Boolean(
        role === 'user' &&
        Array.isArray(content) &&
        content.some((part: Json) => part.type === 'tool_result'),
      ),
    ),
  gemini: ({ contents }) =>
    nextStep(
      (contents as Json[]).map(({ role, parts }) => ({ role, content: parts })),
      ({ content }) => (content as Json[]).some((part) => part.functionResponse),
    ),
}

/** `keys` are the ones each format takes; `models` what it lists, the ones in `sees` with images. */
export async function startProvider(
  keys: Record<'openai' | 'claude' | 'gemini', string[]>,
  models: Record<'openai' | 'claude' | 'gemini', string>,
) {
  const asked: Asked[] = []
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const format = url.pathname.split('/')[1] as keyof typeof keys
    const key = String(
      request.headers['x-api-key'] ??
        request.headers['x-goog-api-key'] ??
        request.headers.authorization?.replace('Bearer ', '') ??
        '',
    )
    let text = ''

    request.on('data', (chunk) => {
      text += String(chunk)
    })
    request.on('end', () => {
      const json = (status: number, body: Json) => {
        response.writeHead(status, { 'content-type': 'application/json' })
        response.end(JSON.stringify(body))
      }

      if (!keys[format]?.includes(key)) return json(401, { error: { message: 'Bad key' } })
      if (request.method === 'GET') {
        const model = models[format]

        return json(
          200,
          format === 'gemini'
            ? {
                models: [
                  { name: `models/${model}`, supportedGenerationMethods: ['generateContent'] },
                ],
              }
            : { data: [{ id: model, architecture: { input_modalities: ['text', 'image'] } }] },
        )
      }
      const body = JSON.parse(text) as Json
      const model = String(body.model ?? /models\/([^:]+):/u.exec(url.pathname)?.[1])

      asked.push({ format, key, model, body })
      const step = stepIn[format](body)

      if (step.status) return json(step.status, { error: { message: 'E2E provider error' } })
      const answer = { openai, claude: anthropic, gemini }[format]

      answer(response, body, step)
    })
  })

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const root = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`

  return {
    asked,
    address: {
      openai: `${root}/openai/v1`,
      claude: `${root}/claude/v1`,
      gemini: `${root}/gemini/v1beta`,
    },
  }
}
