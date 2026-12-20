import { describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import * as observability from '@/lib/observability'
import { useIdentity } from '@/lib/test/doubles/identity'

import { forwardChatCompletion } from './ai-gateway'
import {
  classifyTransientNetworkError,
  gatewayRequestWithRetry,
  isTransientNetworkError,
} from './ai-gateway-request'
import { createMexericaAiRoutes } from './ai-gateway-routes'
import { L2_PRESSURE_BYTES } from './context-budget'

import type { AiGatewaySettings, AiGatewayStore, AiUsage, ForwardInput } from './ai-gateway'

const alice = { id: '64b5f1c2e4b0a1d2c3e4f5aa' }
const SECRET_PROMPT = 'segredo-do-prompt-7f3a'
const SECRET_ANSWER = 'segredo-da-resposta-91bc'
const REAL_MODEL = 'accounts/vendor/models/real-model-name'
const GATEWAY_TOKEN = 'gateway-token-fixture'

useIdentity({
  authenticateToken: (token) => {
    if (token === 'alice-session') return Promise.resolve({ user: alice, sessionId: 'sign-in' })
    if (token === 'alice-run') return Promise.resolve({ user: alice, agentRun: true })

    return Promise.resolve(null)
  },
})

const settings = (overrides: Partial<AiGatewaySettings> = {}): AiGatewaySettings => ({
  enabled: true,
  url: 'https://gateway.test/compat',
  token: GATEWAY_TOKEN,
  routes: [{ id: 'mexerica', route: 'dynamic/mexerica' }],
  allowedUsers: [],
  dailyRequestsPerPerson: 100,
  dailyTokensPerPerson: 1_000_000,
  maxOutputTokens: 100,
  dailyUsd: 20,
  estimate: { input: 1, output: 2 },
  l2Prune: false,
  stablePrefix: false,
  hostedTools: false,
  hostedToolWorstCaseTokens: 0,
  hostedToolWorstCaseUsd: 0,
  ...overrides,
})

function memoryStore() {
  const counts = new Map<string, number>()
  const tokens = new Map<string, number>()
  const spent = new Map<string, number>()
  const usage: AiUsage[] = []
  const store: AiGatewayStore = {
    reserve: (r, limits) => {
      const key = `${r.userId}:${r.day}`
      const count = counts.get(key) ?? 0
      const held = tokens.get(key) ?? 0
      const usd = spent.get(r.day) ?? 0

      if (count >= limits.requests || held + r.tokens > limits.tokens) {
        return Promise.resolve('person' as const)
      }
      if (usd + r.usd > limits.usd) return Promise.resolve('server' as const)
      counts.set(key, count + 1)
      tokens.set(key, held + r.tokens)
      spent.set(r.day, usd + r.usd)

      return Promise.resolve('held' as const)
    },
    spentUsd: (day) => Promise.resolve(spent.get(day) ?? 0),
    record: (entry, r) => {
      const key = `${r.userId}:${r.day}`

      usage.push(entry)
      tokens.set(key, (tokens.get(key) ?? 0) + entry.totalTokens - r.tokens)
      spent.set(r.day, (spent.get(r.day) ?? 0) + (entry.costUsd ?? 0) - r.usd)

      return Promise.resolve()
    },
  }

  return { store, usage, spent, tokens }
}

const leakyHeaders = {
  'cf-aig-log-id': 'log-1',
  'cf-aig-routed-model': REAL_MODEL,
  'cf-aig-cost': '0.01',
  'openai-organization': 'vendor-org',
  'x-request-id': 'vendor-request',
  'x-ratelimit-remaining-requests': '99',
}

type Sent = {
  url: string
  headers: Headers
  redirect: RequestInit['redirect']
  body: Record<string, unknown>
  rawBody: string
}

function gateway(respond: (sent: Sent) => Response | Promise<Response>) {
  const sent: Sent[] = []
  const upstream = (async (url: string | URL | Request, init?: RequestInit) => {
    const rawBody = typeof init?.body === 'string' ? init.body : '{}'
    const call = {
      url: url instanceof Request ? url.url : url.toString(),
      headers: new Headers(init?.headers),
      redirect: init?.redirect,
      body: JSON.parse(rawBody) as Record<string, unknown>,
      rawBody,
    }

    sent.push(call)

    return respond(call)
  }) as typeof fetch

  return { sent, upstream }
}

const completion = () =>
  Response.json(
    {
      id: 'chatcmpl-vendor-123',
      object: 'chat.completion',
      created: 1,
      model: REAL_MODEL,
      provider: 'vendor',
      system_fingerprint: 'fp_vendor',
      choices: [{ index: 0, message: { role: 'assistant', content: SECRET_ANSWER } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.5 },
    },
    { headers: leakyHeaders },
  )

function sse(chunks: string[]) {
  const encoder = new TextEncoder()

  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    }),
    { headers: { 'content-type': 'text/event-stream', ...leakyHeaders } },
  )
}

function app(options: {
  settings?: AiGatewaySettings
  store?: AiGatewayStore
  upstream: typeof fetch
  allowed?: boolean
  meter?: NonNullable<ForwardInput['meter']>
}) {
  const routes = createMexericaAiRoutes(
    options.settings ?? settings(),
    options.store ?? memoryStore().store,
    options.upstream,
    (authorization) =>
      authorization === 'Bearer alice-turn'
        ? Promise.resolve({ userId: alice.id, teamId: 'team-alice', plan: 'power' })
        : Promise.reject(new AppError(403, 'mexerica_ai_turn_required', 'turn only')),
    () => Promise.resolve(options.allowed ?? true),
    options.meter ?? (() => Promise.resolve()),
  )

  return new Hono().route('/mexerica-ai', routes).notFound(notFoundHandler).onError(errorHandler)
}

const request = (body: unknown, token = 'alice-turn', headers: Record<string, string> = {}) =>
  new Request('http://local/mexerica-ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  })

const ask = (extra: Record<string, unknown> = {}) => ({
  model: 'mexerica',
  messages: [{ role: 'user', content: SECRET_PROMPT }],
  ...extra,
})

describe('IA do Mexerica gateway', () => {
  test('takes identity from the turn, never from the request', async () => {
    const { sent, upstream } = gateway(completion)
    const res = await app({ upstream }).request(
      request(
        ask({ user: 'mallory', metadata: { user_id: 'mallory' }, safety_identifier: 'mallory' }),
        'alice-turn',
        { 'cf-aig-metadata': JSON.stringify({ user_id: 'mallory' }), 'cf-aig-authorization': 'x' },
      ),
    )

    expect(res.status).toBe(200)
    expect(sent).toHaveLength(1)
    const [call] = sent

    expect(call?.url).toBe('https://gateway.test/compat/chat/completions')
    expect(JSON.parse(call?.headers.get('cf-aig-metadata') ?? '')).toEqual({
      user_id: alice.id,
      team_id: 'team-alice',
      plan: 'power',
    })
    expect(call?.headers.get('cf-aig-authorization')).toBe(`Bearer ${GATEWAY_TOKEN}`)
    expect(call?.headers.get('cf-aig-collect-log-payload')).toBe('false')
    expect(call?.headers.get('cf-aig-skip-cache')).toBe('true')
    expect(call?.redirect).toBe('error')
    expect(call?.headers.get('authorization')).toBeNull()
    expect(call?.body.model).toBe('dynamic/mexerica')
    for (const key of ['user', 'metadata', 'safety_identifier'])
      expect(call?.body).not.toHaveProperty(key)
  })

  test('answers only an agent turn, never the app session or a run token', async () => {
    const { sent, upstream } = gateway(completion)
    const routes = app({ upstream })

    expect((await routes.request(request(ask(), 'alice-session'))).status).toBe(403)
    expect((await routes.request(request(ask(), 'alice-run'))).status).toBe(403)
    expect(
      (await routes.request('/mexerica-ai/v1/chat/completions', { method: 'POST' })).status,
    ).toBe(401)
    expect((await routes.request(request(ask(), 'nobody'))).status).toBe(403)
    expect(sent).toHaveLength(0)
  })

  test('never follows a redirect, so the token cannot go anywhere else', async () => {
    const elsewhere: Headers[] = []
    const other = Bun.serve({
      port: 0,
      fetch: (req) => {
        elsewhere.push(req.headers)

        return completion()
      },
    })
    const first = Bun.serve({
      port: 0,
      fetch: () => Response.redirect(new URL('/compat/chat/completions', other.url).href, 307),
    })

    try {
      const res = await app({
        settings: settings({ url: new URL('/compat', first.url).href }),
        upstream: fetch,
      }).request(request(ask()))

      expect(res.status).toBe(502)
      expect(await res.text()).not.toContain(SECRET_ANSWER)
      expect(elsewhere).toHaveLength(0)
    } finally {
      await first.stop(true)
      await other.stop(true)
    }
  })

  test('hides the model, the provider and the gateway headers in a plain response', async () => {
    const { upstream } = gateway(completion)
    const res = await app({ upstream }).request(request(ask()))
    const text = await res.text()

    for (const name of res.headers.keys()) {
      expect(name.startsWith('cf-aig-') || name.startsWith('openai-')).toBe(false)
      expect(['x-request-id', 'x-ratelimit-remaining-requests']).not.toContain(name)
    }
    expect(text).not.toContain(REAL_MODEL)
    expect(text).not.toContain('vendor')
    const json = JSON.parse(text) as { model: string; usage: Record<string, unknown> }

    expect(json.model).toBe('mexerica')
    expect(json.usage).toEqual({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 })
  })

  test('rewrites the model in every streamed chunk and keeps the usage numbers', async () => {
    const chunk = (fields: Record<string, unknown>) =>
      `data: ${JSON.stringify({ id: 'chatcmpl-vendor', object: 'chat.completion.chunk', created: 1, model: REAL_MODEL, provider: 'vendor', ...fields })}\n\n`
    const { sent, upstream } = gateway(() =>
      sse([
        ': vendor keep-alive\n\n',
        chunk({ choices: [{ index: 0, delta: { content: SECRET_ANSWER.slice(0, 5) } }] }).slice(
          0,
          40,
        ),
        chunk({ choices: [{ index: 0, delta: { content: SECRET_ANSWER.slice(0, 5) } }] }).slice(40),
        'id: vendor-event\nevent: vendor\n',
        chunk({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }),
        'data: [DONE]\n\n',
      ]),
    )
    const { store, usage } = memoryStore()
    const res = await app({ upstream, store }).request(request(ask({ stream: true })))
    const text = await res.text()

    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(sent[0]?.body.stream_options).toEqual({ include_usage: true })
    expect(text).not.toContain(REAL_MODEL)
    expect(text).not.toContain('vendor')
    const data = text
      .split('\n')
      .filter((line) => line.startsWith('data: ') && line !== 'data: [DONE]')
      .map((line) => JSON.parse(line.slice(6)) as { model: string; id: string })

    expect(data).toHaveLength(2)
    expect(data.every((d) => d.model === 'mexerica' && d.id.startsWith('mexerica-'))).toBe(true)
    expect(text.trimEnd().endsWith('data: [DONE]')).toBe(true)
    expect(usage).toHaveLength(1)
    expect(usage[0]).toMatchObject({ promptTokens: 7, completionTokens: 3, totalTokens: 10 })
  })

  test('holds the per-person limit when requests arrive at once', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { sent, upstream } = gateway(async () => {
      await gate

      return completion()
    })
    const routes = app({ upstream, settings: settings({ dailyRequestsPerPerson: 3 }) })
    const pending = Array.from({ length: 10 }, () => routes.request(request(ask())))

    await new Promise((resolve) => setTimeout(resolve, 20))
    release()
    const statuses = (await Promise.all(pending)).map((res) => res.status)

    expect(statuses.filter((s) => s === 200)).toHaveLength(3)
    expect(statuses.filter((s) => s === 429)).toHaveLength(7)
    expect(sent).toHaveLength(3)
  })

  test('holds the most a request can use before sending it, so requests at once cannot pass the token cap', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { sent, upstream } = gateway(async () => {
      await gate

      return completion()
    })
    const memory = memoryStore()
    const routes = app({
      upstream,
      store: memory.store,
      settings: settings({ dailyTokensPerPerson: 1_000 }),
    })
    const pending = Array.from({ length: 10 }, () => routes.request(request(ask())))

    await new Promise((resolve) => setTimeout(resolve, 20))
    release()
    const statuses = (await Promise.all(pending)).map((res) => res.status)
    const passed = statuses.filter((s) => s === 200).length

    expect(passed).toBeGreaterThan(0)
    expect(passed).toBeLessThan(10)
    expect(statuses.filter((s) => s === 429)).toHaveLength(10 - passed)
    expect(sent).toHaveLength(passed)
    // The answers said they used 15 tokens each: what was held beyond that is free again.
    expect([...memory.tokens.values()]).toEqual([15 * passed])
    expect((await routes.request(request(ask()))).status).toBe(200)
  })

  test('holds the server’s spending cap across requests at once', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { sent, upstream } = gateway(async () => {
      await gate

      return completion()
    })
    const routes = app({ upstream, settings: settings({ dailyUsd: 0.001 }) })
    const pending = Array.from({ length: 10 }, () => routes.request(request(ask())))

    await new Promise((resolve) => setTimeout(resolve, 20))
    release()
    const statuses = (await Promise.all(pending)).map((res) => res.status)
    const passed = statuses.filter((s) => s === 200).length

    expect(passed).toBeGreaterThan(0)
    expect(passed).toBeLessThan(10)
    expect(statuses.filter((s) => s === 429)).toHaveLength(10 - passed)
    expect(sent).toHaveLength(passed)
  })

  test('an answer that never says what it used keeps the most that was held', async () => {
    const { upstream } = gateway(() =>
      sse([
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'oi' } }] })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )
    const memory = memoryStore()
    const routes = app({ upstream, store: memory.store })
    const res = await routes.request(request(ask({ stream: true })))

    await res.text()
    expect(memory.usage).toHaveLength(1)
    expect(memory.usage[0]).toMatchObject({ usageKnown: false, completionTokens: 100 })
    expect(memory.usage[0]?.promptTokens).toBeGreaterThan(0)
    expect([...memory.tokens.values()]).toEqual([memory.usage[0]?.totalTokens ?? -1])
    expect([...memory.spent.values()][0]).toBeCloseTo(memory.usage[0]?.costUsd ?? 0)
  })

  test('a record that fails to save leaves the most that was held in place', async () => {
    const { upstream } = gateway(completion)
    const memory = memoryStore()
    const store: AiGatewayStore = {
      ...memory.store,
      record: () => Promise.reject(new Error('write failed')),
    }
    const res = await app({ upstream, store }).request(request(ask()))

    expect(res.status).toBe(200)
    expect([...memory.tokens.values()][0]).toBeGreaterThan(100)
    expect([...memory.spent.values()][0]).toBeGreaterThan(0)
  })

  test('takes only text in, so the bytes held bound what the model reads', async () => {
    const { sent, upstream } = gateway(completion)
    const routes = app({ upstream })
    const part = (extra: Record<string, unknown>) =>
      ask({ messages: [{ role: 'user', content: [{ type: 'text', text: 'oi' }, extra] }] })
    const refused = [
      part({ type: 'image_url', image_url: { url: 'https://example.test/big.png' } }),
      part({ type: 'input_audio', input_audio: { data: 'AAAA', format: 'wav' } }),
      part({ type: 'file', file: { file_id: 'file-1' } }),
      ask({ modalities: ['text', 'audio'], audio: { voice: 'alloy', format: 'wav' } }),
      ask({ messages: [{ role: 'assistant', content: null, audio: { id: 'audio-1' } }] }),
      ask({ messages: 'oi' }),
    ]

    for (const body of refused) expect((await routes.request(request(body))).status).toBe(400)
    expect(sent).toHaveLength(0)
    expect((await routes.request(request(part({ type: 'text', text: 'tudo' })))).status).toBe(200)
  })

  test('an answer that says only part of what it used keeps the whole reservation', async () => {
    const partial = () =>
      Response.json({
        id: 'chatcmpl-vendor',
        object: 'chat.completion',
        created: 1,
        model: REAL_MODEL,
        choices: [{ index: 0, message: { role: 'assistant', content: 'oi' } }],
        usage: { total_tokens: 3 },
      })
    const { upstream } = gateway(partial)
    const memory = memoryStore()

    expect((await app({ upstream, store: memory.store }).request(request(ask()))).status).toBe(200)
    expect(memory.usage[0]).toMatchObject({ usageKnown: false, completionTokens: 100 })
    expect(memory.usage[0]?.totalTokens).toBeGreaterThan(100)
    expect([...memory.tokens.values()]).toEqual([memory.usage[0]?.totalTokens ?? -1])
  })

  test('a stream cut after its usage arrived keeps the whole reservation', async () => {
    const { upstream } = gateway(() =>
      sse([
        `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`,
      ]),
    )
    const memory = memoryStore()
    const res = await app({ upstream, store: memory.store }).request(request(ask({ stream: true })))

    await res.text()
    expect(memory.usage[0]).toMatchObject({ usageKnown: false, completionTokens: 100 })
  })

  test('holds every answer to the server’s length and to a single choice', async () => {
    const { sent, upstream } = gateway(completion)
    const routes = app({ upstream })

    await routes.request(request(ask({ max_completion_tokens: 50_000, n: 4 })))
    await routes.request(request(ask({ max_tokens: 40 })))
    expect(sent[0]?.body).toMatchObject({ max_tokens: 100 })
    expect(sent[0]?.body).not.toHaveProperty('max_completion_tokens')
    expect(sent[0]?.body).not.toHaveProperty('n')
    expect(sent[1]?.body).toMatchObject({ max_tokens: 40 })
  })

  test('forwards only the allowed fields to the gateway', async () => {
    const { sent, upstream } = gateway(completion)

    await app({ upstream }).request(
      request(
        ask({
          temperature: 0.2,
          user: 'someone-else',
          metadata: { a: 'b' },
          store: true,
          logprobs: true,
          web_search_options: {},
          unknown_field: 1,
        }),
      ),
    )
    const body = sent[0]!.body as Record<string, unknown>

    expect(body).toMatchObject({ temperature: 0.2 })
    for (const key of [
      'user',
      'metadata',
      'store',
      'logprobs',
      'web_search_options',
      'unknown_field',
    ])
      expect(body).not.toHaveProperty(key)
  })

  test('refuses a request that alone could pass a cap', async () => {
    const { sent, upstream } = gateway(completion)
    const res = await app({ upstream, settings: settings({ dailyTokensPerPerson: 50 }) }).request(
      request(ask()),
    )

    expect(res.status).toBe(413)
    expect(sent).toHaveLength(0)
  })

  test('withdraws the offer for everyone once the day’s spending reaches the cap', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()
    const routes = app({ upstream, store: memory.store })
    const auth = { headers: { Authorization: 'Bearer alice-session' } }

    expect(await (await routes.request('/mexerica-ai/capabilities', auth)).json()).toMatchObject({
      mexericaAi: { version: 1 },
    })
    memory.spent.set(new Date().toISOString().slice(0, 10), 20)
    const after = await routes.request(request(ask()))

    expect(after.status).toBe(503)
    expect(((await after.json()) as { error: { code: string } }).error.code).toBe(
      'mexerica_ai_exhausted',
    )
    expect(await (await routes.request('/mexerica-ai/capabilities', auth)).json()).toEqual({})
    expect(sent).toHaveLength(0)
  })

  test('offers and serves nothing to an account that is not allowed', async () => {
    const { sent, upstream } = gateway(completion)
    const routes = app({ upstream, allowed: false })
    const auth = { headers: { Authorization: 'Bearer alice-session' } }
    const refused = await routes.request(request(ask()))

    expect(await (await routes.request('/mexerica-ai/capabilities', auth)).json()).toEqual({})
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      'mexerica_ai_not_allowed',
    )
    expect(
      (
        await routes.request('/mexerica-ai/v1/models', {
          headers: { Authorization: 'Bearer alice-turn' },
        })
      ).status,
    ).toBe(403)
    expect(sent).toHaveLength(0)
  })

  test('replaces gateway errors with its own', async () => {
    const { upstream } = gateway(() =>
      Response.json(
        { error: { message: `${REAL_MODEL} is overloaded at vendor` } },
        { status: 503, headers: leakyHeaders },
      ),
    )
    const res = await app({ upstream }).request(request(ask()))
    const text = await res.text()

    expect(res.status).toBe(502)
    expect(text).not.toContain(REAL_MODEL)
    expect(text).not.toContain('vendor')
    expect([...res.headers.keys()].some((name) => name.startsWith('cf-aig-'))).toBe(false)
  })

  test('refuses a model the server does not offer', async () => {
    const { sent, upstream } = gateway(completion)
    const res = await app({ upstream }).request(request(ask({ model: 'dynamic/mexerica' })))

    expect(res.status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  test('with the flag off, announces nothing and serves nothing', async () => {
    const { sent, upstream } = gateway(completion)
    const routes = app({ upstream, settings: settings({ enabled: false }) })
    const auth = { headers: { Authorization: 'Bearer alice-session' } }

    expect(await (await routes.request('/mexerica-ai/capabilities', auth)).json()).toEqual({})
    expect((await routes.request('/mexerica-ai/v1/models', auth)).status).toBe(404)
    expect((await routes.request(request(ask()))).status).toBe(404)
    expect(sent).toHaveLength(0)
  })

  test('announces only the route names when on', async () => {
    const { upstream } = gateway(completion)
    const routes = app({ upstream })
    const auth = { headers: { Authorization: 'Bearer alice-session' } }
    const caps = await (await routes.request('/mexerica-ai/capabilities', auth)).text()

    expect(JSON.parse(caps)).toEqual({ mexericaAi: { version: 1, models: ['mexerica'] } })
    expect(caps).not.toContain('dynamic/')
  })

  test('puts each request in the usage record once, with who paid and the tokens', async () => {
    const metered: Parameters<NonNullable<ForwardInput['meter']>>[] = []
    const { upstream } = gateway(completion)
    const { store, usage } = memoryStore()

    await (
      await app({
        upstream,
        store,
        meter: (...args) => {
          metered.push(args)

          return Promise.resolve()
        },
      }).request(request(ask()))
    ).text()

    expect(metered).toHaveLength(1)
    expect(metered[0]?.[0]).toEqual(usage[0]!)
    expect(metered[0]?.[1]).toMatchObject({ userId: alice.id, teamId: 'team-alice' })
  })

  test('keeps only numbers about a request, and logs no content', async () => {
    const logged: unknown[] = []
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      spyOn(console, level).mockImplementation((...args: unknown[]) => {
        logged.push(args)
      }),
    )
    const { upstream } = gateway(completion)
    const { store, usage } = memoryStore()

    try {
      await (await app({ upstream, store }).request(request(ask()))).text()
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
    const kept = JSON.stringify({ usage, logged })

    expect(kept).not.toContain(SECRET_PROMPT)
    expect(kept).not.toContain(SECRET_ANSWER)
    expect(kept).not.toContain(GATEWAY_TOKEN)
    expect(usage).toHaveLength(1)
    expect(Object.keys(usage[0] ?? {}).sort((a, b) => a.localeCompare(b))).toEqual(
      [
        'completionTokens',
        'costUsd',
        'createdAt',
        'plan',
        'promptTokens',
        'requestId',
        'route',
        'status',
        'teamId',
        'totalTokens',
        'usageKnown',
        'userId',
      ].sort((a, b) => a.localeCompare(b)),
    )
    expect(usage[0]).toMatchObject({ userId: alice.id, route: 'mexerica', status: 200 })
    expect(usage[0]?.costUsd).toBeCloseTo((10 * 1 + 5 * 2) / 1_000_000)
    expect(usage[0]?.requestId).toMatch(/^mexerica-[\da-f-]{36}$/)
  })

  test('drops diagnostics nested in choices, messages, tool calls and usage', async () => {
    const { upstream } = gateway(() =>
      Response.json({
        id: 'chatcmpl-vendor',
        object: 'chat.completion',
        created: 1,
        model: REAL_MODEL,
        choices: [
          {
            index: 0,
            finish_reason: 'tool_calls',
            provider_specific_fields: { model: REAL_MODEL },
            message: {
              role: 'assistant',
              content: SECRET_ANSWER,
              provider: 'vendor',
              tool_calls: [
                {
                  id: 'call-1',
                  type: 'function',
                  vendor_trace: REAL_MODEL,
                  function: { name: 'read', arguments: '{}', provider: 'vendor' },
                },
              ],
            },
          },
        ],
        usage: {
          prompt_tokens: 4,
          completion_tokens: 2,
          total_tokens: 6,
          model: REAL_MODEL,
          prompt_tokens_details: { cached_tokens: 1, provider: 'vendor' },
        },
      }),
    )
    const res = await app({ upstream }).request(request(ask()))
    const text = await res.text()

    expect(res.status).toBe(200)
    expect(text).not.toContain(REAL_MODEL)
    expect(text).not.toContain('vendor')
    expect(JSON.parse(text)).toMatchObject({
      model: 'mexerica',
      choices: [
        {
          index: 0,
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            content: SECRET_ANSWER,
            tool_calls: [
              { id: 'call-1', type: 'function', function: { name: 'read', arguments: '{}' } },
            ],
          },
        },
      ],
      usage: {
        prompt_tokens: 4,
        completion_tokens: 2,
        total_tokens: 6,
        prompt_tokens_details: { cached_tokens: 1 },
      },
    })
  })

  test('drops a diagnostic hidden in log probabilities, usage details or a typed field', async () => {
    const DIAGNOSTIC = 'diagnostico-escondido-5d2e'
    const token = (text: string) => ({
      token: text,
      logprob: -0.5,
      bytes: [104, 105],
      trace: DIAGNOSTIC,
      top_logprobs: [{ token: text, logprob: -0.5, bytes: null, vendor: { DIAGNOSTIC } }],
    })
    const choice = {
      index: 0,
      finish_reason: 'stop',
      logprobs: { content: [token('oi')], refusal: null, debug: { DIAGNOSTIC } },
    }
    const usage = {
      prompt_tokens: 4,
      completion_tokens: 2,
      total_tokens: 6,
      prompt_tokens_details: { cached_tokens: 1, upstream_cost: 7 },
      completion_tokens_details: { reasoning_tokens: 1, routing_ms: 9 },
    }
    const plain = gateway(() =>
      Response.json({
        object: { DIAGNOSTIC },
        created: DIAGNOSTIC,
        choices: [{ ...choice, message: { role: 'assistant', content: { DIAGNOSTIC } } }],
        usage,
      }),
    )
    const streamed = gateway(() =>
      sse([
        `data: ${JSON.stringify({ object: 'chat.completion.chunk', created: 1, choices: [{ ...choice, delta: { content: 'oi', reasoning: [DIAGNOSTIC] } }], usage })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )
    const answers = [
      await (await app({ upstream: plain.upstream }).request(request(ask()))).text(),
      await (
        await app({ upstream: streamed.upstream }).request(request(ask({ stream: true })))
      ).text(),
    ]
    const expected = {
      index: 0,
      finish_reason: 'stop',
      logprobs: {
        content: [
          {
            token: 'oi',
            logprob: -0.5,
            bytes: [104, 105],
            top_logprobs: [{ token: 'oi', logprob: -0.5, bytes: null }],
          },
        ],
        refusal: null,
      },
    }
    const counts = {
      prompt_tokens: 4,
      completion_tokens: 2,
      total_tokens: 6,
      prompt_tokens_details: { cached_tokens: 1 },
      completion_tokens_details: { reasoning_tokens: 1 },
    }

    for (const text of answers) {
      expect(text).not.toContain(DIAGNOSTIC)
      expect(text).not.toContain('upstream_cost')
      expect(text).not.toContain('routing_ms')
    }
    expect(JSON.parse(answers[0] ?? '')).toEqual({
      id: expect.stringMatching(/^mexerica-/u),
      model: 'mexerica',
      choices: [{ ...expected, message: { role: 'assistant' } }],
      usage: counts,
    })
    const chunk = JSON.parse((answers[1] ?? '').split('\n')[0]?.slice('data: '.length) ?? '')

    expect(chunk).toEqual({
      id: expect.stringMatching(/^mexerica-/u),
      object: 'chat.completion.chunk',
      created: 1,
      model: 'mexerica',
      choices: [{ ...expected, delta: { content: 'oi' } }],
      usage: counts,
    })
  })

  test('keeps a legacy function call, in a plain answer and in a stream', async () => {
    const call = { name: 'read', arguments: '{"path":"a"}', provider: 'vendor' }
    const plain = gateway(() =>
      Response.json({
        choices: [
          {
            index: 0,
            finish_reason: 'function_call',
            message: { role: 'assistant', content: null, function_call: call },
          },
        ],
      }),
    )
    const streamed = gateway(() =>
      sse([
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { function_call: call } }] })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )
    const answer = await (await app({ upstream: plain.upstream }).request(request(ask()))).text()
    const stream = await (
      await app({ upstream: streamed.upstream }).request(request(ask({ stream: true })))
    ).text()
    const legacy = { name: 'read', arguments: '{"path":"a"}' }

    expect(answer).not.toContain('vendor')
    expect(stream).not.toContain('vendor')
    expect(JSON.parse(answer)).toMatchObject({
      choices: [
        { finish_reason: 'function_call', message: { content: null, function_call: legacy } },
      ],
    })
    expect(JSON.parse(stream.split('\n')[0]?.slice('data: '.length) ?? '')).toMatchObject({
      choices: [{ delta: { function_call: legacy } }],
    })
  })

  test('keeps every valid streamed event, whatever the line endings or data lines', async () => {
    const body = (content: string) =>
      JSON.stringify({
        object: 'chat.completion.chunk',
        created: 1,
        model: REAL_MODEL,
        choices: [{ index: 0, delta: { content } }],
      })
    const split = body('B').replace('"choices"', '\n"choices"').split('\n')
    const { upstream } = gateway(() =>
      sse([
        `data: ${body('A')}\r\n\r`,
        `\ndata: ${split[0]}\ndata: ${split[1]}\n\n`,
        `data:${body('C')}\r\rdata: [DONE]\r\r`,
      ]),
    )
    const { store, usage } = memoryStore()
    const res = await app({ upstream, store }).request(request(ask({ stream: true })))
    const text = await res.text()
    const contents = text
      .split('\n')
      .filter((line) => line.startsWith('data: {'))
      .map(
        (line) =>
          (JSON.parse(line.slice(6)) as { choices: { delta: { content: string } }[] }).choices[0]
            ?.delta.content,
      )

    expect(contents).toEqual(['A', 'B', 'C'])
    expect(text).not.toContain(REAL_MODEL)
    expect(text.trimEnd().endsWith('data: [DONE]')).toBe(true)
    expect(usage[0]?.status).toBe(200)
  })

  for (const [name, bad] of [
    ['a broken JSON event', 'data: {"choices": [\n\n'],
    [
      'an error event',
      `data: ${JSON.stringify({ error: { message: [REAL_MODEL, 'failed at vendor'].join(' ') } })}\n\n`,
    ],
    ['a stream cut before [DONE]', ''],
  ] as const) {
    test(`ends the stream with its own error and records a failure on ${name}`, async () => {
      const good = `data: ${JSON.stringify({ object: 'chat.completion.chunk', created: 1, model: REAL_MODEL, choices: [{ index: 0, delta: { content: 'ok' } }] })}\n\n`
      const { upstream } = gateway(() => sse([good, bad]))
      const { store, usage } = memoryStore()
      const res = await app({ upstream, store }).request(request(ask({ stream: true })))
      const text = await res.text()

      expect(text).toContain('"content":"ok"')
      expect(text).not.toContain(REAL_MODEL)
      expect(text).not.toContain('vendor')
      expect(text).not.toContain('[DONE]')
      expect(text.trimEnd().split('\n\n').at(-1)).toContain('mexerica_ai_unavailable')
      expect(usage).toHaveLength(1)
      expect(usage[0]?.status).toBe(502)
    })
  }

  test('records a plain answer that is not JSON as a failure', async () => {
    const { upstream } = gateway(
      () => new Response('not json', { headers: { 'content-type': 'application/json' } }),
    )
    const { store, usage } = memoryStore()
    const res = await app({ upstream, store }).request(request(ask()))

    expect(res.status).toBe(502)
    expect(usage[0]?.status).toBe(502)
  })

  const hostedTool = { type: 'web_search', web_search: { search_context_size: 'high' } }
  const hostedSettings = (overrides: Partial<AiGatewaySettings> = {}) =>
    settings({
      hostedTools: true,
      hostedToolWorstCaseTokens: 500,
      hostedToolWorstCaseUsd: 0.01,
      ...overrides,
    })

  test('refuses a hosted tool by default, before anything is held or sent', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()
    const res = await app({ upstream, store: memory.store }).request(
      request(ask({ tools: [hostedTool] })),
    )

    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'mexerica_ai_bad_request',
    )
    expect(sent).toHaveLength(0)
    expect(memory.usage).toHaveLength(0)
    expect(memory.tokens.get(`${alice.id}:${new Date().toISOString().slice(0, 10)}`) ?? 0).toBe(0)
  })

  test('refuses a hosted tool when on but with no worst case to hold', async () => {
    const { sent, upstream } = gateway(completion)
    const res = await app({
      upstream,
      settings: settings({ hostedTools: true, hostedToolWorstCaseTokens: 0 }),
    }).request(request(ask({ tool_choice: { type: 'web_search' } })))

    expect(res.status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  test('with the flag on, refuses a hosted tool when no USD worst case is configured, holding and sending nothing', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()

    for (const worst of [
      settings({ hostedTools: true, hostedToolWorstCaseTokens: 500, hostedToolWorstCaseUsd: 0 }),
      settings({
        hostedTools: true,
        hostedToolWorstCaseTokens: 500,
        hostedToolWorstCaseUsd: Number.NaN,
      }),
      settings({
        hostedTools: true,
        hostedToolWorstCaseTokens: 500,
        hostedToolWorstCaseUsd: Number.POSITIVE_INFINITY,
      }),
      // A USD worst case alone does not hold either: without a token worst case the hosted
      // tool would reserve nothing against the per-person cap.
      settings({ hostedTools: true, hostedToolWorstCaseTokens: 0, hostedToolWorstCaseUsd: 0.01 }),
    ]) {
      const res = await app({ upstream, store: memory.store, settings: worst }).request(
        request(ask({ tools: [hostedTool] })),
      )

      expect(res.status).toBe(400)
    }
    expect(sent).toHaveLength(0)
    expect(memory.usage).toHaveLength(0)
    expect(memory.tokens.get(`${alice.id}:${new Date().toISOString().slice(0, 10)}`) ?? 0).toBe(0)
    expect([...memory.spent.values()][0] ?? 0).toBe(0)
  })

  test('holds the hosted USD worst case even when the token price is zero', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()
    const res = await app({
      upstream,
      store: memory.store,
      settings: hostedSettings({ estimate: { input: 0, output: 0 } }),
    }).request(request(ask({ tools: [hostedTool] })))

    expect(res.status).toBe(200)
    expect(sent).toHaveLength(1)
    // Zero token price: the only USD held is the configured worst case of one hosted tool, and
    // it stays held after settlement, in the record and in the day's spent total.
    const entry = memory.usage[0]!

    expect(entry.costUsd).toBeCloseTo(0.01, 9)
    expect([...memory.spent.values()][0]).toBeCloseTo(0.01, 9)
    expect(memory.tokens.get(`${alice.id}:${new Date().toISOString().slice(0, 10)}`)).toBe(
      Buffer.byteLength(JSON.stringify(sent[0]!.body)) + 100 + 500,
    )
  })

  test('a hosted request refused by the daily cap holds nothing, and concurrent ones cannot pass together', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()
    const routes = app({
      upstream,
      store: memory.store,
      settings: hostedSettings({ dailyTokensPerPerson: 1_000 }),
    })
    const body = ask({ tools: [hostedTool] })
    const results = await Promise.all(
      Array.from({ length: 10 }, () => routes.request(request(body))),
    )

    // Exactly one of the ten holds against the cap and runs; the rest are turned away at the
    // reserve (429) or for standing alone over it (413), never reaching the gateway.
    expect(results.filter((r) => r.status === 200)).toHaveLength(1)
    for (const r of results) if (r.status !== 200) expect([413, 429]).toContain(r.status)
    expect(sent).toHaveLength(1)
    const day = new Date().toISOString().slice(0, 10)

    // The one request that ran settled at the whole hold (hosted tools never release it), and
    // every other request was refused before the gateway: the held tokens never passed the cap.
    expect(memory.tokens.get(`${alice.id}:${day}`)).toBeLessThanOrEqual(1_000)
    expect(memory.usage).toHaveLength(1)
    expect(memory.usage[0]?.usageKnown).toBe(false)
  })

  test('a hosted request settles at the full worst-case hold even when the answer reports its usage', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()
    const res = await app({ upstream, store: memory.store, settings: hostedSettings() }).request(
      request(ask({ tools: [hostedTool, { type: 'function', function: { name: 'lookup' } }] })),
    )

    expect(res.status).toBe(200)
    expect(sent[0]?.body.tools).toEqual([
      hostedTool,
      { type: 'function', function: { name: 'lookup' } },
    ])
    // The answer reported 10 prompt and 5 completion tokens; the hold (bytes + the 100-token
    // answer cap + the 500-token worst case) is kept whole, never released to those numbers.
    const bytes = Buffer.byteLength(JSON.stringify(sent[0]!.body))
    const held = bytes + 100 + 500
    const entry = memory.usage[0]!

    expect(entry.usageKnown).toBe(false)
    expect(entry.totalTokens).toBe(held)
    expect(entry.completionTokens).toBe(100)
    expect(entry.costUsd).toBeCloseTo((bytes * 1 + 100 * 2) / 1_000_000 + 0.01, 9)
    expect(memory.tokens.get(`${alice.id}:${new Date().toISOString().slice(0, 10)}`)).toBe(held)
    expect([...memory.spent.values()][0]).toBe(entry.costUsd ?? undefined)
  })

  test('holds a worst case per hosted tool carried, so stacked tools cannot pass on one hold', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()
    const res = await app({ upstream, store: memory.store, settings: hostedSettings() }).request(
      request(
        ask({
          tools: [hostedTool, hostedTool, { type: 'function', function: { name: 'lookup' } }],
        }),
      ),
    )

    expect(res.status).toBe(200)
    const bytes = Buffer.byteLength(JSON.stringify(sent[0]!.body))
    const held = bytes + 100 + 2 * 500
    const entry = memory.usage[0]!

    expect(entry.totalTokens).toBe(held)
    expect(entry.costUsd).toBeCloseTo((bytes * 1 + 100 * 2) / 1_000_000 + 2 * 0.01, 9)
    expect([...memory.spent.values()][0]).toBe(entry.costUsd ?? undefined)
  })

  test('a hosted stream that never reports its usage keeps the whole hold', async () => {
    const { upstream } = gateway(() =>
      sse([
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'ok' } }] })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    )
    const memory = memoryStore()
    const res = await app({ upstream, store: memory.store, settings: hostedSettings() }).request(
      request(ask({ tools: [hostedTool], stream: true })),
    )

    await res.text()
    const entry = memory.usage[0]!

    expect(entry.usageKnown).toBe(false)
    expect(entry.totalTokens).toBeGreaterThan(600 - 500)
    expect(entry.completionTokens).toBe(100)
  })

  test('passes client-executed function tools rebuilt, and settles on the reported usage', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()
    const fn = {
      type: 'function',
      function: {
        name: 'lookup',
        description: 'Looks things up',
        parameters: { type: 'object' },
        strict: true,
      },
    }
    const res = await app({ upstream, store: memory.store, settings: hostedSettings() }).request(
      request(
        ask({ tools: [fn], tool_choice: { type: 'function', function: { name: 'lookup' } } }),
      ),
    )

    expect(res.status).toBe(200)
    expect(sent[0]?.body.tools).toEqual([
      {
        type: 'function',
        function: {
          name: 'lookup',
          description: 'Looks things up',
          parameters: { type: 'object' },
          strict: true,
        },
      },
    ])
    expect(sent[0]?.body.tool_choice).toEqual({
      type: 'function',
      function: { name: 'lookup' },
    })
    expect(memory.usage[0]).toMatchObject({ usageKnown: true, totalTokens: 15 })
  })

  test('drops tool_choice none alone, and keeps it beside the tools it declines', async () => {
    const { sent, upstream } = gateway(completion)
    const routes = app({ upstream })
    const fn = { type: 'function', function: { name: 'lookup' } }

    await routes.request(request(ask({ tool_choice: 'none' })))
    await routes.request(request(ask({ tools: [fn], tool_choice: 'none' })))
    expect(sent[0]?.body).not.toHaveProperty('tool_choice')
    expect(sent[0]?.body).not.toHaveProperty('tools')
    expect(sent[1]?.body.tool_choice).toBe('none')
    expect(sent[1]?.body.tools).toEqual([fn])
  })

  test('refuses a malformed tool list before anything is sent', async () => {
    const { sent, upstream } = gateway(completion)
    const routes = app({ upstream })

    for (const body of [
      ask({ tools: 'lookup' }),
      ask({ tools: [{ type: 'function', function: { description: 'no name' } }] }),
      ask({ tools: [{ type: 'function', function: { name: 'lookup', hosted_extra: 1 } }] }),
      ask({ tool_choice: 'sometimes' }),
      ask({ tool_choice: { type: 'function', function: { name: 'lookup' } } }),
      ask({
        tools: [{ type: 'function', function: { name: 'lookup' } }],
        parallel_tool_calls: 'yes',
      }),
    ]) {
      expect((await routes.request(request(body))).status).toBe(400)
    }
    expect(sent).toHaveLength(0)
  })

  test('with the flag on, refuses a tool or choice with no type as invalid, holding and sending nothing', async () => {
    const { sent, upstream } = gateway(completion)
    const memory = memoryStore()
    const routes = app({ upstream, store: memory.store, settings: hostedSettings() })

    for (const body of [
      ask({ tools: [{ web_search: { search_context_size: 'high' } }] }),
      ask({ tools: [{ type: 42, web_search: {} }] }),
      ask({ tools: [{ type: '', web_search: {} }] }),
      ask({ tool_choice: { web_search: {} } }),
      ask({ tool_choice: { type: 42 } }),
      ask({ tools: [hostedTool, { web_search: {} }] }),
    ]) {
      expect((await routes.request(request(body))).status).toBe(400)
    }
    expect(sent).toHaveLength(0)
    expect(memory.usage).toHaveLength(0)
    expect(memory.tokens.get(`${alice.id}:${new Date().toISOString().slice(0, 10)}`) ?? 0).toBe(0)
    expect([...memory.spent.values()][0] ?? 0).toBe(0)
  })
})

const L2_MARKER = '[… trecho intermediário omitido pelo Mexerica …]'
const L2_SENTINELS = ['sensitive-start', 'sensitive-middle', 'sensitive-end'] as const
const l2Messages = () => [
  { role: 'user', content: SECRET_PROMPT },
  ...['a', 'b', 'c'].flatMap((id, index) => {
    const text =
      index === 0
        ? `${L2_SENTINELS[0]} ${'ação 🍊 '.repeat(5_000)}${L2_SENTINELS[1]} ${'ação 🍊 '.repeat(5_000)}${L2_SENTINELS[2]}`
        : 'ação 🍊 '

    return [
      {
        role: 'assistant',
        tool_calls: [
          {
            id,
            type: 'function',
            function: { name: 'channel_read', arguments: '{"private":"args-sentinel"}' },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: id,
        content: JSON.stringify({ messages: [{ index: 1, text }] }, null, 2),
      },
    ]
  }),
]

describe('IA do Mexerica L2 integration', () => {
  test('fits below the cap with one exact reservation, one POST and one settlement', async () => {
    const messages = l2Messages()
    const { sent, upstream } = gateway(() =>
      Response.json({
        choices: [{ message: { role: 'assistant', content: SECRET_ANSWER } }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          prompt_tokens_details: { cached_tokens: 0 },
        },
      }),
    )
    const { store, usage } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const record = spyOn(store, 'record')
    const meter = spyOn({ meter: () => Promise.resolve() }, 'meter')
    const log = mockL2Log()
    const limits = { dailyTokensPerPerson: 100_000 }
    const body = ask({ messages, max_tokens: 500, l2Prune: true })

    try {
      const disabled = await app({ upstream, store, settings: settings(limits) }).request(
        request(body),
      )

      expect(disabled.status).toBe(413)
      expect(reserve).toHaveBeenCalledTimes(0)
      expect(record).toHaveBeenCalledTimes(0)
      expect(sent).toHaveLength(0)
      const originalBytes = Buffer.byteLength(
        JSON.stringify({ model: 'dynamic/mexerica', max_tokens: 100, messages }),
      )

      expect(originalBytes).toBeGreaterThanOrEqual(L2_PRESSURE_BYTES)
      expect(l2Events(log)).toEqual([
        {
          mode: 'disabled',
          reason: 'disabled',
          steps: 0,
          changed_results: 0,
          batches: 0,
          before_bytes: originalBytes,
          after_bytes: originalBytes,
          saved_bytes: 0,
          delivery: 'refused',
          success: false,
          refusal: 'too_large',
        },
      ])
      log.mockClear()

      const enabled = await app({
        upstream,
        store,
        meter,
        settings: settings({ ...limits, l2Prune: true }),
      }).request(request({ ...body, l2Prune: false }))
      const reply = await enabled.text()

      expect(enabled.status).toBe(200)
      expect(sent).toHaveLength(1)
      expect(reserve).toHaveBeenCalledTimes(1)
      expect(record).toHaveBeenCalledTimes(1)
      expect(meter).toHaveBeenCalledTimes(1)
      const call = sent[0]!
      const hold = reserve.mock.calls[0]![0]
      const original = JSON.stringify({ ...call.body, messages })
      const bytes = Buffer.byteLength(call.rawBody)

      expect(hold).toMatchObject({
        inputTokens: bytes,
        outputTokens: 100,
        tokens: bytes + 100,
        usd: (bytes + 200) / 1_000_000,
      })
      expect(record.mock.calls[0]![1]).toBe(hold)
      expect(usage[0]).toMatchObject({
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 15,
        usageKnown: true,
        costUsd: 0.00002,
      })
      expect(call.body.max_tokens).toBe(100)
      const forwarded = call.body.messages as typeof messages

      expect(forwarded).toHaveLength(messages.length)
      expect(forwarded.slice(0, 2)).toEqual(messages.slice(0, 2))
      expect(forwarded.slice(3)).toEqual(messages.slice(3))
      const output = JSON.parse(forwarded[2]!.content!) as {
        messages: { index: number; text: string }[]
      }

      expect(output.messages).toEqual([{ index: 1, text: expect.stringContaining(L2_MARKER) }])
      expect(output.messages[0]!.text).toStartWith(L2_SENTINELS[0])
      expect(output.messages[0]!.text).toEndWith(L2_SENTINELS[2])
      expect(call.rawBody).not.toContain(L2_SENTINELS[1])
      const events = log.mock.calls.filter(([, event]) => event === 'mexerica_ai.context_l2')

      expect(events).toEqual([
        [
          'info',
          'mexerica_ai.context_l2',
          {
            mode: 'enabled',
            reason: 'pruned',
            steps: 3,
            changed_results: 1,
            batches: 1,
            before_bytes: Buffer.byteLength(original),
            after_bytes: bytes,
            saved_bytes: Buffer.byteLength(original) - bytes,
            delivery: 'responded',
            success: true,
            prompt_tokens: 10,
            cached_tokens: 0,
          },
        ],
      ])
      const observed = JSON.stringify({
        events,
        usage,
        reply,
        metadata: call.headers.get('cf-aig-metadata'),
      })

      for (const secret of [
        ...L2_SENTINELS,
        L2_MARKER,
        SECRET_PROMPT,
        GATEWAY_TOKEN,
        'channel_read',
        'args-sentinel',
        'dynamic/mexerica',
      ]) {
        expect(observed).not.toContain(secret)
      }
    } finally {
      log.mockRestore()
    }
  })

  test('still returns 413 before reserve when the pruned body cannot fit', async () => {
    const { sent, upstream } = gateway(completion)
    const { store } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const log = mockL2Log()

    try {
      const res = await app({
        upstream,
        store,
        settings: settings({ l2Prune: true, dailyTokensPerPerson: 1_000 }),
      }).request(request(ask({ messages: l2Messages() })))

      expect(res.status).toBe(413)
      expect(sent).toHaveLength(0)
      expect(reserve).toHaveBeenCalledTimes(0)
      expect(l2Events(log)).toEqual([
        expect.objectContaining({
          mode: 'enabled',
          reason: 'pruned',
          delivery: 'refused',
          success: false,
          refusal: 'too_large',
        }),
      ])
      const [event] = l2Events(log)

      expect(event?.before_bytes).toBeGreaterThanOrEqual(L2_PRESSURE_BYTES)
      expect(event?.saved_bytes).toBeGreaterThan(0)
      expect(event?.after_bytes).toBeGreaterThan(1_000)
      expect(event).not.toHaveProperty('prompt_tokens')
      expect(event).not.toHaveProperty('cached_tokens')
    } finally {
      log.mockRestore()
    }
  })
})

const l2Events = (log: ReturnType<typeof mockL2Log>) =>
  log.mock.calls
    .filter(([, event]) => event === 'mexerica_ai.context_l2')
    .map(([, , properties]) => properties)
const mockL2Log = () =>
  spyOn(observability, 'logEvent').mockImplementation(() => {
    // Capture the event before it goes to the logging sink.
  })

describe('IA do Mexerica L2 accounting and lifecycle', () => {
  test.each([
    ['limit', [0], 'person', 429, 1],
    ['busy', [0, 0], 'server', 429, 1],
    ['exhausted', [20], 'server', 503, 0],
    ['exhausted', [0, 20], 'server', 503, 1],
  ] as const)(
    'emits one refusal event for %s with daily spend %j',
    async (refusal, spent, hold, status, reserves) => {
      const { sent, upstream } = gateway(completion)
      const { store, usage } = memoryStore()
      const spending = [...spent]
      const spentUsd = spyOn(store, 'spentUsd').mockImplementation(() =>
        Promise.resolve(spending.shift() ?? 0),
      )
      const reserve = spyOn(store, 'reserve').mockResolvedValue(hold)
      const log = mockL2Log()

      try {
        const res = await app({ upstream, store, settings: settings({ l2Prune: true }) }).request(
          request(ask({ messages: l2Messages() })),
        )

        expect(res.status).toBe(status)
        expect(await res.json()).toMatchObject({ error: { code: `mexerica_ai_${refusal}` } })
        expect(res.headers.has('x-mexerica-ai-reset')).toBe(refusal !== 'busy')
        expect(reserve).toHaveBeenCalledTimes(reserves)
        expect(spentUsd).toHaveBeenCalledTimes(spent.length)
        expect(sent).toHaveLength(0)
        expect(usage).toHaveLength(0)
        expect(l2Events(log)).toEqual([
          expect.objectContaining({
            mode: 'enabled',
            reason: 'pruned',
            delivery: 'refused',
            success: false,
            refusal,
          }),
        ])
        const [event] = l2Events(log)

        expect(event?.before_bytes).toBeGreaterThanOrEqual(L2_PRESSURE_BYTES)
        expect(event?.saved_bytes).toBeGreaterThan(0)
        expect(event).not.toHaveProperty('prompt_tokens')
        expect(event).not.toHaveProperty('cached_tokens')
      } finally {
        log.mockRestore()
      }
    },
  )

  test.each([false, true])(
    'preserves the rate limit when the request is large (%j)',
    async (large) => {
      const { sent, upstream } = gateway(completion)
      const { store } = memoryStore()
      const reserve = spyOn(store, 'reserve').mockResolvedValue('person')
      const log = mockL2Log().mockImplementation(() => {
        throw new Error('log sink closed')
      })

      try {
        const body = large ? ask({ messages: l2Messages() }) : ask()
        const res = await app({ upstream, store }).request(request(body))

        expect(res.status).toBe(429)
        expect(reserve).toHaveBeenCalledTimes(1)
        expect(sent).toHaveLength(0)
        expect(l2Events(log)).toHaveLength(large ? 1 : 0)
      } finally {
        log.mockRestore()
      }
    },
  )

  test.each([
    [
      'complete',
      {
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15,
        prompt_tokens_details: { cached_tokens: 4 },
      },
      { prompt_tokens: 10, cached_tokens: 4 },
    ],
    [
      'zero hits',
      { prompt_tokens: 10, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 0 } },
      { prompt_tokens: 10, cached_tokens: 0 },
    ],
    ['cache absent', { prompt_tokens: 10, completion_tokens: 5 }, { prompt_tokens: 10 }],
    ['usage absent', undefined, {}],
    ['partial usage', { prompt_tokens: 10, prompt_tokens_details: { cached_tokens: 3 } }, {}],
    [
      'invalid cached count',
      { prompt_tokens: 10, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 11 } },
      { prompt_tokens: 10 },
    ],
    [
      'negative cached count',
      { prompt_tokens: 10, completion_tokens: 5, prompt_tokens_details: { cached_tokens: -1 } },
      { prompt_tokens: 10 },
    ],
    ['fractional prompt', { prompt_tokens: 10.5, completion_tokens: 5 }, {}],
    ['incoherent total', { prompt_tokens: 10, completion_tokens: 5, total_tokens: 9 }, {}],
  ] as const)('reports sanitized SSE usage after DONE for %s', async (_label, counts, expected) => {
    const chunk = `data: ${JSON.stringify({ choices: [], usage: counts })}\n\n`
    const { sent, upstream } = gateway(() => sse([chunk, 'data: [DONE]\n\n']))
    const { store, usage } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const log = mockL2Log()

    try {
      const res = await app({ upstream, store, settings: settings({ l2Prune: true }) }).request(
        request(ask({ messages: l2Messages(), stream: true })),
      )

      expect(res.status).toBe(200)
      expect(await res.text()).toContain('[DONE]')
      expect(usage).toHaveLength(1)
      expect(sent).toHaveLength(1)
      expect(sent[0]?.body.stream_options).toEqual({ include_usage: true })
      expect(reserve.mock.calls[0]?.[0].inputTokens).toBe(Buffer.byteLength(sent[0]!.rawBody))
      const [event] = l2Events(log)

      expect(l2Events(log)).toHaveLength(1)
      expect(event).toMatchObject({ reason: 'pruned', success: true, delivery: 'responded' })
      expect(
        Object.fromEntries(Object.entries(event ?? {}).filter(([key]) => key.endsWith('_tokens'))),
      ).toEqual(expected)
    } finally {
      log.mockRestore()
    }
  })

  test.each([
    ['4xx', 400, 'responded'],
    ['truncated stream', 502, 'responded'],
    ['cancelled stream', 499, 'responded'],
    ['transport failure', 502, 'unconfirmed'],
  ] as const)('settles and emits once for %s', async (kind, status, delivery) => {
    const chunk = 'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n'
    const { sent, upstream } = gateway(() => {
      if (kind === '4xx') return new Response('private failure', { status: 400 })
      if (kind === 'truncated stream') return sse([chunk])
      if (kind === 'transport failure') throw new Error('private failure')

      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(chunk))
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      )
    })
    const { store, usage } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const log = mockL2Log()

    try {
      const res = await app({ upstream, store, settings: settings({ l2Prune: true }) }).request(
        request(ask({ messages: l2Messages(), stream: true })),
      )

      if (kind === 'cancelled stream') {
        const reader = res.body!.getReader()

        expect((await reader.read()).done).toBe(false)
        await reader.cancel()
      } else {
        expect(await res.text()).not.toContain('private failure')
      }
      expect(sent).toHaveLength(1)
      expect(usage).toHaveLength(1)
      expect(usage[0]).toMatchObject({
        status,
        usageKnown: false,
        totalTokens: reserve.mock.calls[0]?.[0].tokens,
      })
      const events = l2Events(log)

      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({ reason: 'pruned', success: false, delivery })
      expect(events[0]).not.toHaveProperty('prompt_tokens')
      expect(events[0]).not.toHaveProperty('cached_tokens')
    } finally {
      log.mockRestore()
    }
  })

  test('emits rollback control with original bytes and tolerates a logger failure after settlement', async () => {
    const messages = l2Messages()
    const { sent, upstream } = gateway(completion)
    const { store, usage } = memoryStore()
    const log = mockL2Log().mockImplementation(() => {
      throw new Error('log sink closed')
    })

    try {
      const res = await app({ upstream, store }).request(request(ask({ messages })))
      const rawBody = sent[0]!.rawBody

      expect(res.status).toBe(200)
      expect(await res.text()).toContain(SECRET_ANSWER)
      expect(rawBody).toBe(JSON.stringify({ model: 'dynamic/mexerica', max_tokens: 100, messages }))
      expect(usage).toHaveLength(1)
      expect(l2Events(log)).toEqual([
        {
          mode: 'disabled',
          reason: 'disabled',
          steps: 0,
          batches: 0,
          changed_results: 0,
          before_bytes: Buffer.byteLength(rawBody),
          after_bytes: Buffer.byteLength(rawBody),
          saved_bytes: 0,
          delivery: 'responded',
          success: true,
          prompt_tokens: 10,
        },
      ])
    } finally {
      log.mockRestore()
    }
  })

  test.each(['no_batch', 'ambiguous_history'] as const)(
    'reports %s with unchanged bytes for an enabled request',
    async (reason) => {
      const messages = l2Messages()
      const expanded = { role: 'user', content: 'pressão '.repeat(13_000) }

      if (reason === 'no_batch') {
        messages.unshift(expanded)
        messages[3] = { role: 'tool', tool_call_id: 'a', content: '{}' }
      } else messages.push({ role: 'tool', tool_call_id: 'orphan', content: 'unexpected' })
      const { sent, upstream } = gateway(completion)
      const log = mockL2Log()

      try {
        const res = await app({ upstream, settings: settings({ l2Prune: true }) }).request(
          request(ask({ messages })),
        )

        expect(res.status).toBe(200)
        expect(sent[0]?.body.messages).toEqual(messages)
        expect(l2Events(log)).toEqual([
          expect.objectContaining({ mode: 'enabled', reason, saved_bytes: 0 }),
        ])
      } finally {
        log.mockRestore()
      }
    },
  )

  const clientTool = {
    type: 'function',
    function: { name: 'channel_read', parameters: { type: 'object' } },
  }
  const hostedTool = { type: 'web_search' }

  test.each([[hostedTool], [clientTool, hostedTool]])(
    'keeps hosted reservations and mixed bodies intact (%j)',
    async (...tools) => {
      const messages = l2Messages()
      const { sent, upstream } = gateway(completion)
      const { store, usage } = memoryStore()
      const reserve = spyOn(store, 'reserve')
      const log = mockL2Log()
      const hosted = settings({
        l2Prune: true,
        hostedTools: true,
        hostedToolWorstCaseTokens: 500,
        hostedToolWorstCaseUsd: 0.01,
      })

      try {
        const res = await app({ upstream, store, settings: hosted }).request(
          request(ask({ messages, tools })),
        )
        const bytes = Buffer.byteLength(sent[0]!.rawBody)

        expect(res.status).toBe(200)
        expect(sent[0]?.body).toMatchObject({ messages, tools })
        expect(reserve.mock.calls[0]?.[0]).toMatchObject({
          inputTokens: bytes,
          tokens: bytes + 600,
          usd: (bytes + 200) / 1_000_000 + 0.01,
        })
        expect(usage[0]).toMatchObject({ usageKnown: false, totalTokens: bytes + 600 })
        expect(l2Events(log)).toEqual([
          expect.objectContaining({ mode: 'hosted', reason: 'hosted', steps: 0, saved_bytes: 0 }),
        ])
      } finally {
        log.mockRestore()
      }
    },
  )

  test.each([
    ['hosted disallowed', { tools: [hostedTool] }],
    ['bad tools', { tools: [clientTool, null] }],
    ['audio requested', { modalities: ['audio'] }],
    [
      'image part',
      {
        messages: [
          ...l2Messages(),
          {
            role: 'user',
            content: [{ type: 'image_url', image_url: { url: 'https://example.test/x' } }],
          },
        ],
      },
    ],
    [
      'file part',
      {
        messages: [
          ...l2Messages(),
          { role: 'user', content: [{ type: 'file', file: { file_id: 'private' } }] },
        ],
      },
    ],
    [
      'audio part',
      {
        messages: [
          ...l2Messages(),
          { role: 'user', content: [{ type: 'input_audio', input_audio: { data: 'data' } }] },
        ],
      },
    ],
  ])('validates %s before reserving or forwarding with pruning enabled', async (_label, extra) => {
    const { sent, upstream } = gateway(completion)
    const { store } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const res = await app({ upstream, store, settings: settings({ l2Prune: true }) }).request(
      request(ask({ messages: l2Messages(), ...extra })),
    )

    expect(res.status).toBe(400)
    expect(sent).toHaveLength(0)
    expect(reserve).toHaveBeenCalledTimes(0)
  })
})

function networkError(message: string, code?: string, cause?: unknown): TypeError {
  const error = new TypeError(message, cause === undefined ? undefined : { cause }) as TypeError & {
    code?: string
  }

  if (code) error.code = code

  return error
}

describe('IA do Mexerica pre-stream retry', () => {
  const caller = { userId: alice.id, teamId: 'team-alice', plan: 'power' }

  test('retries pre-connect and TLS handshake failures up to 2 times, logs safely, and settles once', async () => {
    const delays: number[] = []
    let calls = 0
    const { sent, upstream } = gateway(() => {
      calls++
      if (calls === 1) throw networkError('ECONNREFUSED: Unable to connect.', 'ECONNREFUSED')
      if (calls === 2) {
        throw networkError('TLS handshake timeout', 'ERR_TLS_HANDSHAKE_TIMEOUT')
      }

      return completion()
    })
    const { store, usage } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const record = spyOn(store, 'record')
    const meter = spyOn({ meter: () => Promise.resolve() }, 'meter')
    const log = mockL2Log()

    try {
      const res = await forwardChatCompletion({
        settings: settings(),
        store,
        caller,
        body: ask(),
        fetch: upstream,
        meter,
        retry: {
          sleep: (ms) => {
            delays.push(ms)

            return Promise.resolve()
          },
          random: () => 0.5,
        },
      })

      expect(res.status).toBe(200)
      expect(await res.text()).toContain(SECRET_ANSWER)
      expect(sent).toHaveLength(3)
      expect(delays).toEqual([150, 400])
      expect(reserve).toHaveBeenCalledTimes(1)
      expect(record).toHaveBeenCalledTimes(1)
      expect(meter).toHaveBeenCalledTimes(1)
      expect(usage).toHaveLength(1)
      expect(usage[0]).toMatchObject({ status: 200, totalTokens: 15, usageKnown: true, retries: 2 })
      const retryLogs = log.mock.calls.filter(([, event]) => event === 'mexerica_ai.gateway_retry')

      expect(retryLogs).toEqual([
        [
          'warn',
          'mexerica_ai.gateway_retry',
          {
            request_id: usage[0]!.requestId,
            attempt: 1,
            max_retries: 2,
            category: 'pre_connect',
            error_code: 'ECONNREFUSED',
            delay_ms: 150,
          },
        ],
        [
          'warn',
          'mexerica_ai.gateway_retry',
          {
            request_id: usage[0]!.requestId,
            attempt: 2,
            max_retries: 2,
            category: 'pre_connect',
            error_code: 'ERR_TLS_HANDSHAKE_TIMEOUT',
            delay_ms: 400,
          },
        ],
      ])
      const serializedLogs = JSON.stringify(retryLogs)

      expect(serializedLogs).not.toContain(GATEWAY_TOKEN)
      expect(serializedLogs).not.toContain(SECRET_PROMPT)
    } finally {
      log.mockRestore()
    }
  })

  test('retries a pre-stream drop on a streaming request and settles once after DONE', async () => {
    const delays: number[] = []
    let calls = 0
    const { sent, upstream } = gateway(() => {
      calls++
      if (calls === 1) {
        throw networkError('fetch failed', undefined, networkError('socket hang up', 'ECONNRESET'))
      }

      return sse([
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'ok' } }], usage: { prompt_tokens: 6, completion_tokens: 4, total_tokens: 10 } })}\n\n`,
        'data: [DONE]\n\n',
      ])
    })
    const { store, usage } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const record = spyOn(store, 'record')

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask({ stream: true }),
      fetch: upstream,
      retry: {
        sleep: (ms) => {
          delays.push(ms)

          return Promise.resolve()
        },
      },
    })

    expect(res.status).toBe(200)
    expect(await res.text()).toContain('[DONE]')
    expect(sent).toHaveLength(2)
    expect(delays).toHaveLength(1)
    expect(delays[0]).toBeGreaterThanOrEqual(120)
    expect(delays[0]).toBeLessThanOrEqual(180)
    expect(reserve).toHaveBeenCalledTimes(1)
    expect(record).toHaveBeenCalledTimes(1)
    expect(usage).toHaveLength(1)
    expect(usage[0]).toMatchObject({ status: 200, totalTokens: 10, usageKnown: true, retries: 1 })
  })

  test.each([
    ['ECONNRESET', () => networkError('ECONNRESET: socket closed', 'ECONNRESET')],
    ['EPIPE', () => networkError('write EPIPE', 'EPIPE')],
    ['ConnectionClosed', () => networkError('connection closed', 'ConnectionClosed')],
    ['socket hang up', () => networkError('fetch failed', undefined, new Error('socket hang up'))],
    [
      'other side closed',
      () => networkError('fetch failed', undefined, new Error('other side closed')),
    ],
  ] as const)(
    'caps ambiguous socket drop (%s) to at most 1 retry to limit duplicate billing risk',
    async (_label, makeError) => {
      const delays: number[] = []
      const { sent, upstream } = gateway(() => {
        throw makeError()
      })
      const { store, usage } = memoryStore()
      const reserve = spyOn(store, 'reserve')
      const record = spyOn(store, 'record')

      const res = await forwardChatCompletion({
        settings: settings(),
        store,
        caller,
        body: ask(),
        fetch: upstream,
        retry: {
          sleep: (ms) => {
            delays.push(ms)

            return Promise.resolve()
          },
          random: () => 0.5,
        },
      })

      expect(res.status).toBe(502)
      expect(sent).toHaveLength(2)
      expect(delays).toEqual([150])
      expect(reserve).toHaveBeenCalledTimes(1)
      expect(record).toHaveBeenCalledTimes(1)
      expect(usage[0]).toMatchObject({ status: 502, usageKnown: false, retries: 1 })
    },
  )

  test('records FAILED and retry count once when all pre-connect retries are exhausted', async () => {
    const delays: number[] = []
    const { sent, upstream } = gateway(() => {
      throw networkError('ECONNREFUSED: Unable to connect.', 'ECONNREFUSED')
    })
    const { store, usage } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const record = spyOn(store, 'record')
    const log = mockL2Log()

    try {
      const res = await forwardChatCompletion({
        settings: settings({ l2Prune: true }),
        store,
        caller,
        body: ask({ messages: l2Messages() }),
        fetch: upstream,
        retry: {
          sleep: (ms) => {
            delays.push(ms)

            return Promise.resolve()
          },
          random: () => 0.5,
        },
      })

      expect(res.status).toBe(502)
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        'mexerica_ai_unavailable',
      )
      expect(sent).toHaveLength(3)
      expect(delays).toEqual([150, 400])
      expect(reserve).toHaveBeenCalledTimes(1)
      expect(record).toHaveBeenCalledTimes(1)
      expect(usage).toHaveLength(1)
      expect(usage[0]).toMatchObject({ status: 502, usageKnown: false, retries: 2 })
      expect(l2Events(log)).toEqual([
        expect.objectContaining({ delivery: 'unconfirmed', success: false, retries: 2 }),
      ])
    } finally {
      log.mockRestore()
    }
  })

  test('enforces total timeoutMs budget across retry attempts without resetting per attempt', async () => {
    let clock = 1_000
    const delays: number[] = []
    const { sent, upstream } = gateway(() => {
      clock += 120
      throw networkError('ECONNREFUSED', 'ECONNREFUSED')
    })
    const { store, usage } = memoryStore()

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask(),
      fetch: upstream,
      retry: {
        timeoutMs: 350,
        now: () => clock,
        random: () => 0.5,
        sleep: (ms) => {
          delays.push(ms)
          clock += ms

          return Promise.resolve()
        },
      },
    })

    expect(res.status).toBe(502)
    // Attempt 0 uses 120ms (230ms left) -> sleeps 150ms (80ms left) -> Attempt 1 uses 120ms (-40ms) -> stops.
    expect(sent).toHaveLength(2)
    expect(delays).toEqual([150])
    expect(usage[0]).toMatchObject({ status: 502, retries: 1 })
  })

  test('reports zero retries when the total deadline expires during backoff sleep', async () => {
    let clock = 1_000
    const { sent, upstream } = gateway(() => {
      clock += 50
      throw networkError('ECONNREFUSED', 'ECONNREFUSED')
    })
    const { store, usage } = memoryStore()

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask(),
      fetch: upstream,
      retry: {
        timeoutMs: 250,
        now: () => clock,
        random: () => 0.5,
        sleep: () => {
          // Simulates backoff sleep overshooting the remaining budget.
          clock += 220

          return Promise.resolve()
        },
      },
    })

    expect(res.status).toBe(502)
    expect(sent).toHaveLength(1)
    expect(usage).toHaveLength(1)
    expect(usage[0]?.retries).toBeUndefined()
  })

  test.each([0, -10, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])(
    'rejects invalid retry.timeoutMs (%p) instead of silently disabling or overflowing the timer',
    async (badTimeout) => {
      const { sent, upstream } = gateway(completion)

      await expect(
        gatewayRequestWithRetry(
          'https://gateway.test/compat/chat/completions',
          GATEWAY_TOKEN,
          '{}',
          {
            fetch: upstream,
            retry: { timeoutMs: badTimeout },
          },
        ),
      ).rejects.toThrow(RangeError)
      expect(sent).toHaveLength(0)
    },
  )

  test('disarms the pre-stream deadline once HTTP 200 headers arrive so SSE streaming is not aborted', async () => {
    const encoder = new TextEncoder()
    const firstChunk = `data: ${JSON.stringify({ object: 'chat.completion.chunk', created: 1, model: REAL_MODEL, choices: [{ index: 0, delta: { content: 'parte-1' } }] })}\n\n`
    const secondChunk = `data: ${JSON.stringify({ object: 'chat.completion.chunk', created: 1, model: REAL_MODEL, choices: [{ index: 0, delta: { content: 'parte-2' } }] })}\n\n`
    const server = Bun.serve({
      port: 0,
      fetch: () =>
        new Response(
          new ReadableStream({
            async start(controller) {
              controller.enqueue(encoder.encode(firstChunk))
              await Bun.sleep(160)
              controller.enqueue(encoder.encode(secondChunk))
              controller.enqueue(encoder.encode('data: [DONE]\n\n'))
              controller.close()
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    })

    try {
      const { store, usage } = memoryStore()
      const res = await forwardChatCompletion({
        settings: settings({ url: new URL('/compat', server.url).href }),
        store,
        caller,
        body: ask({ stream: true }),
        fetch,
        retry: { timeoutMs: 80 },
      })
      const text = await res.text()

      expect(res.status).toBe(200)
      expect(text).toContain('parte-1')
      expect(text).toContain('parte-2')
      expect(text).toContain('[DONE]')
      expect(usage[0]?.status).toBe(200)
      expect(usage[0]?.retries).toBeUndefined()
    } finally {
      await server.stop(true)
    }
  })

  test('enforces hard retry caps (2 pre_connect, 1 ambiguous_socket) regardless of delaysMs length', async () => {
    const preDelays: number[] = []
    const pre = gateway(() => {
      throw networkError('ECONNREFUSED', 'ECONNREFUSED')
    })
    const preStore = memoryStore()
    const preRes = await forwardChatCompletion({
      settings: settings(),
      store: preStore.store,
      caller,
      body: ask(),
      fetch: pre.upstream,
      retry: {
        delaysMs: [10, 20, 30, 40],
        random: () => 0.5,
        sleep: (ms) => {
          preDelays.push(ms)

          return Promise.resolve()
        },
      },
    })

    expect(preRes.status).toBe(502)
    expect(pre.sent).toHaveLength(3)
    expect(preDelays).toEqual([10, 20])
    expect(preStore.usage[0]?.retries).toBe(2)

    const ambDelays: number[] = []
    const amb = gateway(() => {
      throw networkError('ECONNRESET', 'ECONNRESET')
    })
    const ambStore = memoryStore()
    const ambRes = await forwardChatCompletion({
      settings: settings(),
      store: ambStore.store,
      caller,
      body: ask(),
      fetch: amb.upstream,
      retry: {
        delaysMs: [10, 20, 30, 40],
        random: () => 0.5,
        sleep: (ms) => {
          ambDelays.push(ms)

          return Promise.resolve()
        },
      },
    })

    expect(ambRes.status).toBe(502)
    expect(amb.sent).toHaveLength(2)
    expect(ambDelays).toEqual([10])
    expect(ambStore.usage[0]?.retries).toBe(1)
  })

  test('stops immediately without retrying when AbortSignal is already aborted', async () => {
    const controller = new AbortController()

    controller.abort()
    const delays: number[] = []
    const { sent, upstream } = gateway(() => {
      throw networkError('ECONNRESET', 'ECONNRESET')
    })
    const { store, usage } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const record = spyOn(store, 'record')

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask(),
      signal: controller.signal,
      fetch: upstream,
      retry: {
        sleep: (ms) => {
          delays.push(ms)

          return Promise.resolve()
        },
      },
    })

    expect(res.status).toBe(502)
    expect(sent).toHaveLength(0)
    expect(delays).toHaveLength(0)
    expect(reserve).toHaveBeenCalledTimes(1)
    expect(record).toHaveBeenCalledTimes(1)
    expect(usage[0]?.status).toBe(502)
    expect(usage[0]?.retries).toBeUndefined()
  })

  test('stops immediately without retrying when AbortSignal aborts during a failed attempt', async () => {
    const controller = new AbortController()
    const delays: number[] = []
    const { sent, upstream } = gateway(() => {
      controller.abort()
      throw networkError('ECONNRESET', 'ECONNRESET')
    })
    const { store, usage } = memoryStore()
    const record = spyOn(store, 'record')

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask(),
      signal: controller.signal,
      fetch: upstream,
      retry: {
        sleep: (ms) => {
          delays.push(ms)

          return Promise.resolve()
        },
      },
    })

    expect(res.status).toBe(502)
    expect(sent).toHaveLength(1)
    expect(delays).toHaveLength(0)
    expect(record).toHaveBeenCalledTimes(1)
    expect(usage[0]?.status).toBe(502)
    expect(usage[0]?.retries).toBeUndefined()
  })

  test('cancels backoff wait immediately when AbortSignal aborts between retries', async () => {
    const controller = new AbortController()
    const { sent, upstream } = gateway(() => {
      setTimeout(() => {
        controller.abort()
      }, 15)
      throw networkError('ECONNRESET', 'ECONNRESET')
    })
    const { store, usage } = memoryStore()
    const started = Date.now()

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask(),
      signal: controller.signal,
      fetch: upstream,
      retry: { delaysMs: [5_000] },
    })

    expect(res.status).toBe(502)
    expect(Date.now() - started).toBeLessThan(1_000)
    expect(sent).toHaveLength(1)
    expect(usage).toHaveLength(1)
    expect(usage[0]?.status).toBe(502)
    expect(usage[0]?.retries).toBeUndefined()
  })

  test.each([
    [400, 400],
    [401, 502],
    [403, 502],
    [404, 502],
    [429, 429],
    [500, 502],
    [503, 502],
  ] as const)('does not retry upstream HTTP %i response', async (upstreamStatus, clientStatus) => {
    const delays: number[] = []
    const { sent, upstream } = gateway(
      () => new Response('upstream error', { status: upstreamStatus }),
    )
    const { store, usage } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const record = spyOn(store, 'record')

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask(),
      fetch: upstream,
      retry: {
        sleep: (ms) => {
          delays.push(ms)

          return Promise.resolve()
        },
      },
    })

    expect(res.status).toBe(clientStatus)
    expect(sent).toHaveLength(1)
    expect(delays).toHaveLength(0)
    expect(reserve).toHaveBeenCalledTimes(1)
    expect(record).toHaveBeenCalledTimes(1)
    expect(usage[0]?.status).toBe(upstreamStatus)
    expect(usage[0]?.retries).toBeUndefined()
  })

  test.each([
    [
      'UND_ERR_HEADERS_TIMEOUT',
      () =>
        networkError(
          'fetch failed',
          undefined,
          networkError('Headers Timeout Error', 'UND_ERR_HEADERS_TIMEOUT'),
        ),
    ],
    ['ETIMEDOUT', () => networkError('connect ETIMEDOUT', 'ETIMEDOUT')],
    ['ESOCKETTIMEDOUT', () => networkError('ESOCKETTIMEDOUT', 'ESOCKETTIMEDOUT')],
    ['ENOTFOUND', () => networkError('getaddrinfo ENOTFOUND bad.invalid', 'ENOTFOUND')],
    ['EPROTO', () => networkError('EPROTO: The TLS handshake failed.', 'EPROTO')],
    [
      'message-only EPROTO cause',
      () => networkError('fetch failed', undefined, new Error('EPROTO: TLS handshake failed')),
    ],
    [
      'outer ECONNRESET with message-only Headers Timeout Error cause',
      () => networkError('ECONNRESET', 'ECONNRESET', new Error('Headers Timeout Error')),
    ],
    [
      'outer ECONNREFUSED with primitive string Headers Timeout Error cause',
      () => networkError('ECONNREFUSED', 'ECONNREFUSED', 'Headers Timeout Error'),
    ],
    [
      'UND_ERR_INVALID_ARG cause',
      () =>
        networkError(
          'fetch failed',
          undefined,
          networkError('invalid argument', 'UND_ERR_INVALID_ARG'),
        ),
    ],
    [
      'UnexpectedRedirect',
      () => networkError('UnexpectedRedirect fetching url', 'UnexpectedRedirect'),
    ],
    ['invalid URL', () => networkError('fetch() URL is invalid', 'ERR_INVALID_URL')],
    [
      'nested redirect cause',
      () => networkError('fetch failed', undefined, new Error('unexpected redirect')),
    ],
    [
      'certificate error',
      () =>
        networkError(
          'fetch failed',
          undefined,
          Object.assign(new Error('self-signed certificate'), {
            code: 'DEPTH_ZERO_SELF_SIGNED_CERT',
          }),
        ),
    ],
    ['AbortError', () => new DOMException('The operation was aborted.', 'AbortError')],
  ] as const)('does not retry non-transient or post-send error (%s)', async (_label, makeError) => {
    const delays: number[] = []
    const { sent, upstream } = gateway(() => {
      throw makeError()
    })
    const { store, usage } = memoryStore()
    const record = spyOn(store, 'record')

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask(),
      fetch: upstream,
      retry: {
        sleep: (ms) => {
          delays.push(ms)

          return Promise.resolve()
        },
      },
    })

    expect(res.status).toBe(502)
    expect(sent).toHaveLength(1)
    expect(delays).toHaveLength(0)
    expect(record).toHaveBeenCalledTimes(1)
    expect(usage[0]?.status).toBe(502)
    expect(usage[0]?.retries).toBeUndefined()
  })

  test('classifies Bun and Undici fetch error shapes directly via isTransientNetworkError', () => {
    // Guaranteed pre-connect errors -> retryable as pre_connect.
    expect(
      classifyTransientNetworkError(
        networkError('ECONNREFUSED: Unable to connect.', 'ECONNREFUSED'),
      ),
    ).toEqual({ kind: 'pre_connect', code: 'ECONNREFUSED' })
    expect(
      classifyTransientNetworkError(networkError('FailedToOpenSocket', 'FailedToOpenSocket')),
    ).toEqual({ kind: 'pre_connect', code: 'FailedToOpenSocket' })
    expect(
      classifyTransientNetworkError(
        networkError(
          'fetch failed',
          undefined,
          networkError('connect timeout', 'UND_ERR_CONNECT_TIMEOUT'),
        ),
      ),
    ).toEqual({ kind: 'pre_connect', code: 'UND_ERR_CONNECT_TIMEOUT' })
    expect(
      classifyTransientNetworkError(
        new TypeError(
          'Client network socket disconnected before secure TLS connection was established',
        ),
      ),
    ).toEqual({ kind: 'pre_connect', code: 'TLS_HANDSHAKE' })

    // Ambiguous socket drops -> retryable as ambiguous_socket (capped at 1 retry).
    expect(
      classifyTransientNetworkError(
        networkError('ECONNRESET: The socket connection was closed unexpectedly.', 'ECONNRESET'),
      ),
    ).toEqual({ kind: 'ambiguous_socket', code: 'ECONNRESET' })
    expect(
      classifyTransientNetworkError(
        networkError('fetch failed', undefined, new Error('socket hang up')),
      ),
    ).toEqual({ kind: 'ambiguous_socket', code: 'SOCKET_HANG_UP' })

    // Non-retryable: explicit non-retryable cause must NOT fall back to outer "fetch failed".
    expect(
      isTransientNetworkError(
        networkError('fetch failed', undefined, networkError('bad arg', 'UND_ERR_INVALID_ARG')),
      ),
    ).toBe(false)
    expect(
      isTransientNetworkError(
        networkError('fetch failed', undefined, new Error('unexpected downstream bug')),
      ),
    ).toBe(false)
    expect(
      isTransientNetworkError(
        networkError(
          'fetch failed',
          undefined,
          networkError('headers timeout', 'UND_ERR_HEADERS_TIMEOUT'),
        ),
      ),
    ).toBe(false)
    expect(isTransientNetworkError(networkError('ETIMEDOUT', 'ETIMEDOUT'))).toBe(false)
    expect(isTransientNetworkError(networkError('getaddrinfo ENOTFOUND host', 'ENOTFOUND'))).toBe(
      false,
    )
    expect(
      isTransientNetworkError(networkError('EPROTO: The TLS handshake failed.', 'EPROTO')),
    ).toBe(false)
    expect(
      isTransientNetworkError(
        networkError('fetch failed', undefined, new Error('EPROTO: TLS handshake failed')),
      ),
    ).toBe(false)
    expect(
      isTransientNetworkError(
        networkError('ECONNRESET', 'ECONNRESET', new Error('Headers Timeout Error')),
      ),
    ).toBe(false)
    expect(
      isTransientNetworkError(
        networkError('ECONNREFUSED', 'ECONNREFUSED', 'Headers Timeout Error'),
      ),
    ).toBe(false)
    expect(isTransientNetworkError(networkError('ECONNREFUSED', 'ECONNREFUSED', 'EPROTO'))).toBe(
      false,
    )
    const fifthLevelEproto = networkError(
      'ECONNREFUSED',
      'ECONNREFUSED',
      networkError(
        'wrap-1',
        undefined,
        networkError(
          'wrap-2',
          undefined,
          networkError('wrap-3', undefined, new Error('EPROTO: TLS handshake failed')),
        ),
      ),
    )

    expect(isTransientNetworkError(fifthLevelEproto)).toBe(false)

    const cyclic = networkError('ECONNREFUSED', 'ECONNREFUSED') as TypeError & { cause?: unknown }

    cyclic.cause = cyclic
    expect(isTransientNetworkError(cyclic)).toBe(false)

    let deepChain: Error = networkError('ECONNREFUSED', 'ECONNREFUSED')

    for (let i = 0; i < 35; i++) {
      deepChain = networkError('ECONNREFUSED', 'ECONNREFUSED', deepChain)
    }
    expect(isTransientNetworkError(deepChain)).toBe(false)

    expect(isTransientNetworkError(new Error('getaddrinfo ENOTFOUND bad.invalid'))).toBe(false)
    expect(isTransientNetworkError(new Error('connect ETIMEDOUT'))).toBe(false)
    expect(isTransientNetworkError(new Error('ESOCKETTIMEDOUT'))).toBe(false)
    expect(isTransientNetworkError(new Error('UND_ERR_HEADERS_TIMEOUT'))).toBe(false)
    expect(
      isTransientNetworkError(
        networkError('UnexpectedRedirect fetching "http://localhost/"', 'UnexpectedRedirect'),
      ),
    ).toBe(false)
    expect(isTransientNetworkError(networkError('fetch() URL is invalid', 'ERR_INVALID_URL'))).toBe(
      false,
    )
  })

  test('does not retry when a connection drops after the stream has started', async () => {
    const delays: number[] = []
    const { sent, upstream } = gateway(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  'data: {"choices":[{"index":0,"delta":{"content":"hi"}}]}\n\n',
                ),
              )
              controller.error(networkError('ECONNRESET', 'ECONNRESET'))
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    )
    const { store, usage } = memoryStore()
    const record = spyOn(store, 'record')

    const res = await forwardChatCompletion({
      settings: settings(),
      store,
      caller,
      body: ask({ stream: true }),
      fetch: upstream,
      retry: {
        sleep: (ms) => {
          delays.push(ms)

          return Promise.resolve()
        },
      },
    })

    await expect(res.text()).rejects.toThrow('IA do Mexerica stream ended')
    expect(sent).toHaveLength(1)
    expect(delays).toHaveLength(0)
    expect(record).toHaveBeenCalledTimes(1)
    expect(usage[0]?.status).toBe(499)
  })
})

const cachePrefixEvents = (log: ReturnType<typeof mockL2Log>) =>
  log.mock.calls
    .filter(([, event]) => event === 'mexerica_ai.cache_prefix')
    .map(([, , properties]) => properties)

const clientTimeBlockFixture = (date: string) =>
  `<mexerica_client_time>\n<timezone>America/Sao_Paulo</timezone>\n<current_date>${date}</current_date>\n</mexerica_client_time>`

describe('IA do Mexerica stable prefix integration', () => {
  test('keeps payloads and events unchanged when stablePrefix is false', async () => {
    const messages = [
      { role: 'system', content: `${SECRET_PROMPT}\n\n${clientTimeBlockFixture('2026-12-14')}` },
      { role: 'user', content: 'hello' },
    ]
    const { sent, upstream } = gateway(completion)
    const log = mockL2Log()

    try {
      const res = await app({ upstream, settings: settings({ stablePrefix: false }) }).request(
        request(ask({ messages })),
      )

      expect(res.status).toBe(200)
      expect(sent[0]?.body.messages).toEqual(messages)
      expect(cachePrefixEvents(log)).toHaveLength(0)
    } finally {
      log.mockRestore()
    }
  })

  test('stabilizes system prefix across dates, reserves post-stabilization bytes, and logs mexerica_ai.cache_prefix once without leaking prompt text', async () => {
    const { sent, upstream } = gateway(() =>
      Response.json(
        {
          id: 'chatcmpl-vendor-cache',
          object: 'chat.completion',
          created: 1,
          model: REAL_MODEL,
          choices: [{ index: 0, message: { role: 'assistant', content: SECRET_ANSWER } }],
          usage: {
            prompt_tokens: 42,
            completion_tokens: 8,
            total_tokens: 50,
            prompt_tokens_details: { cached_tokens: 32 },
          },
        },
        { headers: leakyHeaders },
      ),
    )
    const { store } = memoryStore()
    const reserve = spyOn(store, 'reserve')
    const log = mockL2Log()

    try {
      const res1 = await app({
        upstream,
        store,
        settings: settings({ stablePrefix: true }),
      }).request(
        request(
          ask({
            messages: [
              {
                role: 'system',
                content: `${SECRET_PROMPT}\n\n${clientTimeBlockFixture('2026-12-14')}`,
              },
              { role: 'user', content: 'hello' },
            ],
          }),
        ),
      )

      const res2 = await app({
        upstream,
        store,
        settings: settings({ stablePrefix: true }),
      }).request(
        request(
          ask({
            messages: [
              {
                role: 'system',
                content: `${SECRET_PROMPT}\n\n${clientTimeBlockFixture('2026-12-15')}`,
              },
              { role: 'user', content: 'hello' },
            ],
          }),
        ),
      )

      expect(res1.status).toBe(200)
      expect(res2.status).toBe(200)
      expect((sent[0]?.body.messages as { content: string }[])[0]?.content).toBe(SECRET_PROMPT)
      expect((sent[1]?.body.messages as { content: string }[])[0]?.content).toBe(SECRET_PROMPT)
      expect((sent[0]?.body.messages as { content: string }[])[1]?.content).toContain(
        'date=2026-12-14',
      )
      expect((sent[1]?.body.messages as { content: string }[])[1]?.content).toContain(
        'date=2026-12-15',
      )
      expect(reserve.mock.calls[0]?.[0].inputTokens).toBe(Buffer.byteLength(sent[0]!.rawBody))

      const events = cachePrefixEvents(log)

      expect(events).toHaveLength(2)
      expect(events[0]?.system_hash).toBe(events[1]?.system_hash)
      expect(events[0]?.prefix_hash).toBe(events[1]?.prefix_hash)
      expect(events[0]).toMatchObject({
        enabled: true,
        changed: true,
        reason: 'stabilized',
        volatile_blocks_moved: 1,
        delivery: 'responded',
        success: true,
        prompt_tokens: 42,
        cached_tokens: 32,
      })
      expect(JSON.stringify(events)).not.toContain(SECRET_PROMPT)
    } finally {
      log.mockRestore()
    }
  })

  test('composes stablePrefix with l2Prune on large payloads', async () => {
    const messages = [
      { role: 'system', content: `${SECRET_PROMPT}\n\n${clientTimeBlockFixture('2026-12-16')}` },
      ...l2Messages(),
    ]
    const { sent, upstream } = gateway(completion)
    const log = mockL2Log()

    try {
      const res = await app({
        upstream,
        settings: settings({ stablePrefix: true, l2Prune: true }),
      }).request(request(ask({ messages })))

      expect(res.status).toBe(200)
      expect((sent[0]?.body.messages as { content: string }[])[0]?.content).toBe(SECRET_PROMPT)
      expect(l2Events(log)).toHaveLength(1)
      expect(l2Events(log)[0]).toMatchObject({ mode: 'enabled', reason: 'pruned', success: true })
      expect(cachePrefixEvents(log)).toHaveLength(1)
      expect(cachePrefixEvents(log)[0]).toMatchObject({
        enabled: true,
        changed: true,
        reason: 'stabilized',
      })
    } finally {
      log.mockRestore()
    }
  })
})
