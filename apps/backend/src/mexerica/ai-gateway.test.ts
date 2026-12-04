import { describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler, notFoundHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import { createMexericaAiRoutes } from './ai-gateway-routes'

import type { AiGatewaySettings, AiGatewayStore, AiUsage } from './ai-gateway'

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
  dailyRequestsPerPerson: 100,
  estimate: { input: 1, output: 2 },
  ...overrides,
})

function memoryStore() {
  const counts = new Map<string, number>()
  const usage: AiUsage[] = []
  const store: AiGatewayStore = {
    reserve: (userId, day, limit) => {
      const key = `${userId}:${day}`
      const count = counts.get(key) ?? 0

      if (count >= limit) return Promise.resolve(false)
      counts.set(key, count + 1)

      return Promise.resolve(true)
    },
    record: (entry) => {
      usage.push(entry)

      return Promise.resolve()
    },
  }

  return { store, usage }
}

const leakyHeaders = {
  'cf-aig-log-id': 'log-1',
  'cf-aig-routed-model': REAL_MODEL,
  'cf-aig-cost': '0.01',
  'openai-organization': 'vendor-org',
  'x-request-id': 'vendor-request',
  'x-ratelimit-remaining-requests': '99',
}

type Sent = { url: string; headers: Headers; body: Record<string, unknown> }

function gateway(respond: (sent: Sent) => Response | Promise<Response>) {
  const sent: Sent[] = []
  const upstream = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = {
      url: url instanceof Request ? url.url : url.toString(),
      headers: new Headers(init?.headers),
      body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
        string,
        unknown
      >,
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
}) {
  const routes = createMexericaAiRoutes(
    options.settings ?? settings(),
    options.store ?? memoryStore().store,
    options.upstream,
    (userId) => Promise.resolve({ userId, teamId: 'team-alice', plan: 'power' }),
  )

  return new Hono().route('/mexerica-ai', routes).notFound(notFoundHandler).onError(errorHandler)
}

const request = (body: unknown, token = 'alice-session', headers: Record<string, string> = {}) =>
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
  test('takes identity from the session, never from the request', async () => {
    const { sent, upstream } = gateway(completion)
    const res = await app({ upstream }).request(
      request(
        ask({ user: 'mallory', metadata: { user_id: 'mallory' }, safety_identifier: 'mallory' }),
        'alice-session',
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
    expect(call?.headers.get('authorization')).toBeNull()
    expect(call?.body.model).toBe('dynamic/mexerica')
    for (const key of ['user', 'metadata', 'safety_identifier'])
      expect(call?.body).not.toHaveProperty(key)
  })

  test('refuses callers that are not a signed-in person', async () => {
    const { sent, upstream } = gateway(completion)
    const routes = app({ upstream })

    expect((await routes.request(request(ask(), 'alice-run'))).status).toBe(403)
    expect((await routes.request(request(ask(), 'nobody'))).status).toBe(401)
    expect(sent).toHaveLength(0)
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
        'route',
        'status',
        'teamId',
        'totalTokens',
        'userId',
      ].sort((a, b) => a.localeCompare(b)),
    )
    expect(usage[0]).toMatchObject({ userId: alice.id, route: 'mexerica', status: 200 })
    expect(usage[0]?.costUsd).toBeCloseTo((10 * 1 + 5 * 2) / 1_000_000)
  })
})
