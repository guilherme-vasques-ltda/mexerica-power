import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'
import { test } from 'node:test'

import { proveTool } from './tool-proof.ts'

import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'
import type { ServerResponse } from 'node:http'
import type { TestContext } from 'node:test'

type Request = {
  model: string
  messages: { role: string; content: string }[]
  tools: {
    name?: string
    input_schema?: unknown
    function?: { name: string; parameters: unknown }
  }[]
  max_tokens?: number
  max_completion_tokens?: number
  reasoning_effort?: string
  stream: boolean
}

type Reply = (body: Request, response: ServerResponse) => void

async function provider(t: TestContext, protocol: CompatibleProtocol, reply: Reply) {
  const apiKey = randomBytes(24).toString('hex')
  const seen: Request[] = []
  const anthropic = protocol === 'anthropic-messages'
  const route = anthropic ? '/messages' : '/chat/completions'
  const header = anthropic ? 'x-api-key' : 'authorization'
  const expected = anthropic ? apiKey : `Bearer ${apiKey}`
  const server = createServer((incoming, response) => {
    void text(incoming).then((raw) => {
      assert.equal(incoming.method, 'POST')
      assert.equal(incoming.url, `/v1${route}`)
      assert.ok(incoming.headers[header] === expected)
      assert.ok(!raw.includes(apiKey))
      const body = JSON.parse(raw) as Request

      seen.push(body)
      reply(body, response)
    })
  })

  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()

  assert.ok(address && typeof address !== 'string')
  const baseUrl = `http://localhost:${String(address.port)}/v1`
  const input = { baseUrl, protocol, apiKey, model: 'test-model' }
  const prove = (signal = t.signal) => proveTool(input, signal)

  return { prove, seen, input, header, route }
}

function codeIn(body: Request) {
  const match = /"([a-f0-9]{16})"/u.exec(body.messages[0].content)

  assert.ok(match)

  return match[1]
}

function answer(protocol: CompatibleProtocol, code: string, fault = 'none') {
  const name = fault === 'other tool' ? 'channel_post' : 'confirm_sample'
  const args = { code, ...(fault === 'extra' && { other: true }) }
  const calls = (tool: unknown) => {
    if (fault === 'text') return []

    return fault === 'multiple' ? [tool, tool] : [tool]
  }

  if (protocol === 'anthropic-messages') {
    const input = fault === 'malformed' ? 'invalid' : args

    return {
      role: 'assistant',
      stop_reason: 'tool_use',
      content: [
        { type: 'text', text: code },
        ...calls({ type: 'tool_use', id: 'one', name, input }),
      ],
    }
  }
  const fn = { name, arguments: fault === 'malformed' ? '{' : JSON.stringify(args) }
  const tool_calls = calls({ type: 'function', id: 'one', function: fn })
  const message = { role: 'assistant', content: code, tool_calls }

  return { choices: [{ finish_reason: 'tool_calls', message }] }
}

function send(response: ServerResponse, body: unknown) {
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

for (const protocol of ['openai-chat', 'anthropic-messages'] as const) {
  test(`${protocol} checks one call over a local session and never returns tool output`, async (t) => {
    const { input, header, route, prove, seen } = await provider(t, protocol, (body, response) => {
      send(response, answer(protocol, codeIn(body)))
    })
    const original = globalThis.fetch
    let local = 0

    t.mock.method(globalThis, 'fetch', (url: string, init?: RequestInit) => {
      if (!url.startsWith(input.baseUrl)) {
        local++
        const ticket = new Headers(init?.headers).get(header)

        assert.ok(ticket && !ticket.includes(input.apiKey))
        assert.equal(new URL(url).pathname, route)
        assert.equal(init?.redirect, 'error')
      }

      return original(url, init)
    })
    assert.equal(await prove(), 'ok')
    assert.equal(local, 1)
    assert.equal(seen.length, 1)
    const [body] = seen
    const [tool] = body.tools

    assert.equal(body.model, input.model)
    assert.equal(body.stream, false)
    assert.equal(body.max_tokens, 128)
    assert.equal(body.messages.length, 1)
    assert.equal(body.messages[0].role, 'user')
    assert.equal(body.tools.length, 1)
    assert.equal(tool.function?.name ?? tool.name, 'confirm_sample')
    assert.deepEqual(tool.function?.parameters ?? tool.input_schema, {
      type: 'object',
      properties: { code: { type: 'string' } },
      required: ['code'],
      additionalProperties: false,
    })
  })

  test(`${protocol} rejects text, replayed challenges and invalid tool calls`, async (t) => {
    const faults = ['none', 'replay', 'other tool', 'extra', 'multiple', 'malformed', 'text']
    let first = ''
    const { prove, seen } = await provider(t, protocol, (body, response) => {
      const code = codeIn(body)
      const fault = faults[seen.length - 1]

      first ||= code
      send(response, answer(protocol, fault === 'replay' ? first : code, fault))
    })

    for (const fault of faults)
      assert.equal(await prove(), fault === 'none' ? 'ok' : 'unsupported', fault)
    assert.equal(seen.length, faults.length)
    assert.equal(new Set(seen.map(codeIn)).size, seen.length)
  })

  test(`${protocol} never retries a refusal, follows a redirect or exposes a key`, async (t) => {
    const logged: string[] = []
    const { prove, seen, input } = await provider(t, protocol, (_body, response) => {
      const status = [401, 403, 429, 307][seen.length - 1]

      response.writeHead(status, { location: `${input.baseUrl}/redirect` })
      response.end(JSON.stringify({ error: { message: input.apiKey } }))
    })

    t.mock.method(console, 'warn', (...args: unknown[]) => logged.push(JSON.stringify(args)))
    for (const status of ['key', 'key', 'api', 'unreached']) assert.equal(await prove(), status)
    assert.equal(seen.length, 4)
    assert.ok(!logged.join('').includes(input.apiKey))
  })

  test(`${protocol} cancellation before or during a request makes no further call`, async (t) => {
    const controller = new AbortController()
    const { prove, seen } = await provider(t, protocol, () => controller.abort())

    assert.equal(await prove(AbortSignal.abort()), 'unreached')
    assert.equal(seen.length, 0)
    assert.equal(await prove(controller.signal), 'unreached')
    assert.equal(seen.length, 1)
  })
}

test('the direct OpenAI request uses its token limit with no retry', async (t) => {
  const { input, route, seen } = await provider(t, 'openai-chat', (body, response) => {
    send(response, answer('openai-chat', codeIn(body)))
  })
  const baseUrl = 'https://api.openai.com/v1'
  const original = globalThis.fetch

  t.mock.method(globalThis, 'fetch', (url: string, init?: RequestInit) => {
    if (new URL(url).protocol === 'http:') return original(url, init)
    assert.equal(url, baseUrl + route)
    assert.equal(init?.redirect, 'manual')

    return original(input.baseUrl + route, init)
  })
  assert.equal(await proveTool({ ...input, baseUrl }, t.signal), 'ok')
  assert.equal(seen.length, 1)
  assert.equal(seen[0].max_completion_tokens, 128)
  assert.equal(seen[0].max_tokens, undefined)
  assert.equal(seen[0].reasoning_effort, undefined)
  assert.equal(await proveTool({ ...input, baseUrl, model: 'gpt-6-luna' }, t.signal), 'ok')
  assert.equal(seen[1].reasoning_effort, 'none')
  assert.equal(await proveTool({ ...input, baseUrl, model: 'gpt-6-sol' }, t.signal), 'ok')
  assert.equal(seen[2].reasoning_effort, 'none')
})

test('only the official OpenAI address turns reasoning off for a model that needs it', async (t) => {
  const { input, seen } = await provider(t, 'openai-chat', (body, response) => {
    send(response, answer('openai-chat', codeIn(body)))
  })

  assert.equal(await proveTool({ ...input, model: 'gpt-6-luna' }, t.signal), 'ok')
  assert.equal(seen[0].reasoning_effort, undefined)
})
