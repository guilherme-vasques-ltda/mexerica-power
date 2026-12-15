import assert from 'node:assert/strict'
import { test } from 'node:test'

import { nodeFetch, routeFetchThroughChromium } from '../chromium-fetch.ts'

import {
  OPENROUTER_KEY_URL,
  OPENROUTER_MAX_BODY_BYTES,
  OPENROUTER_MAX_RETRY_AFTER_MS,
  isOpenRouterUrl,
  readOpenRouterUsage,
  retryAfterMs,
  sanitizeOpenRouterUsage,
} from './openrouter-usage.ts'

import type { Net } from 'electron'

const KEY = 'synthetic-test-key'
const now = Date.parse('2026-12-15T14:30:00Z')
const body = {
  data: {
    limit: 20,
    limit_remaining: 14,
    usage: 6,
    free_model_daily_requests: { limit: 50, used: 10, remaining: 40 },
  },
}

function answering(respond: () => Response | Promise<Response>) {
  const asked: { url: string; init?: RequestInit }[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: String(url), init })

    return respond()
  }) as typeof fetch

  return { asked, deps: { fetchImpl, now: () => now } }
}

test('reads the key’s own route with the key, once, never following a redirect', async () => {
  const { asked, deps } = answering(() => Response.json(body))
  const result = await readOpenRouterUsage(KEY, deps)

  assert.deepEqual(result, { ok: true, data: body.data })
  assert.equal(asked.length, 1)
  assert.equal(asked[0].url, 'https://openrouter.ai/api/v1/key')
  assert.equal(OPENROUTER_KEY_URL, 'https://openrouter.ai/api/v1/key')
  assert.equal(asked[0].init?.method, 'GET')
  assert.equal(asked[0].init?.redirect, 'manual')
  assert.equal(asked[0].init?.credentials, 'omit')
  const headers = new Headers(asked[0].init?.headers)

  assert.equal(headers.get('authorization'), `Bearer ${KEY}`)
  assert.equal(headers.get('accept'), 'application/json')
  assert.ok(asked[0].init?.signal)
  assert.ok(!JSON.stringify(result).includes(KEY))
})

test('only the allowlisted figures leave the reader', async () => {
  const { deps } = answering(() =>
    Response.json({
      data: {
        ...body.data,
        label: 'sk-or-v1-abc…xyz',
        hash: 'deadbeef',
        rate_limit: { requests: 20, interval: '1m' },
        budgets: [{ limit: 5 }],
        limit_reset: 'monthly',
        include_byok_in_limit: false,
        is_free_tier: false,
        usage_daily: '1',
        free_model_daily_requests: { limit: 50, used: 1.5, remaining: 49, note: 'x' },
      },
      meta: { account: 'someone' },
    }),
  )

  assert.deepEqual(await readOpenRouterUsage(KEY, deps), {
    ok: true,
    data: {
      limit: 20,
      limit_remaining: 14,
      limit_reset: 'monthly',
      usage: 6,
      include_byok_in_limit: false,
      is_free_tier: false,
      free_model_daily_requests: { limit: 50, remaining: 49 },
    },
  })
})

test('a body that is not OpenRouter’s answer is an invalid response', async () => {
  for (const respond of [
    () => new Response('{not json', { status: 200 }),
    () => new Response('<html>hi</html>', { status: 200 }),
    () => Response.json({ data: null }),
    () => Response.json([]),
    () => new Response(`{"data":{"label":"${'x'.repeat(OPENROUTER_MAX_BODY_BYTES)}"}}`),
    () =>
      new Response('{}', {
        headers: { 'content-length': String(OPENROUTER_MAX_BODY_BYTES + 1) },
      }),
  ])
    assert.deepEqual(await readOpenRouterUsage(KEY, answering(respond).deps), {
      ok: false,
      reason: 'invalid_response',
    })
})

test('each status reads as its own failure, never OpenRouter’s words', async () => {
  const cases: [number, string][] = [
    [204, 'unavailable'],
    [301, 'unavailable'],
    [302, 'unavailable'],
    [307, 'unavailable'],
    [308, 'unavailable'],
    [401, 'unauthorized'],
    [402, 'unavailable'],
    [403, 'forbidden'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [502, 'unavailable'],
    [503, 'unavailable'],
  ]

  for (const [status, reason] of cases) {
    const { asked, deps } = answering(
      () =>
        new Response(status === 204 ? null : '{"error":{"message":"Key sk-or-v1 revoked"}}', {
          status,
          ...(status >= 300 && status < 400 ? { headers: { location: 'https://evil.test' } } : {}),
        }),
    )
    const result = await readOpenRouterUsage(KEY, deps)

    assert.deepEqual(
      result,
      { ok: false, reason, ...(status === 402 ? { discardPrevious: true } : {}) },
      String(status),
    )
    assert.equal(asked.length, 1, String(status))
  }
})

test('a 429 says how long OpenRouter asks to wait', async () => {
  const { deps } = answering(
    () => new Response('', { status: 429, headers: { 'retry-after': '120' } }),
  )

  assert.deepEqual(await readOpenRouterUsage(KEY, deps), {
    ok: false,
    reason: 'rate_limited',
    retryAfterMs: 120_000,
  })
})

test('Retry-After as seconds or a date, bounded, and ignored when it says nothing', () => {
  assert.equal(retryAfterMs('30', now), 30_000)
  assert.equal(retryAfterMs(new Date(now + 90_000).toUTCString(), now), 90_000)
  assert.equal(retryAfterMs('999999', now), OPENROUTER_MAX_RETRY_AFTER_MS)
  for (const value of [
    null,
    '',
    'soon',
    '-5',
    '0',
    '2027-01-01',
    new Date(now - 1000).toUTCString(),
  ])
    assert.equal(retryAfterMs(value, now), undefined, String(value))
})

test('nothing answering is a network failure; too slow, a timeout', async () => {
  const network = answering(() => Promise.reject(new TypeError('fetch failed')))
  const slow = answering(() => Promise.reject(new DOMException('slow', 'TimeoutError')))
  const cut = answering(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"data":'))
            controller.error(new DOMException('slow', 'AbortError'))
          },
        }),
      ),
  )

  assert.deepEqual(await readOpenRouterUsage(KEY, network.deps), { ok: false, reason: 'network' })
  assert.deepEqual(await readOpenRouterUsage(KEY, slow.deps), { ok: false, reason: 'timeout' })
  assert.deepEqual(await readOpenRouterUsage(KEY, cut.deps), { ok: false, reason: 'timeout' })
})

test('only OpenRouter’s own address counts as OpenRouter', () => {
  assert.equal(isOpenRouterUrl('https://openrouter.ai/api/v1'), true)
  assert.equal(isOpenRouterUrl('https://openrouter.ai/api/v1/'), true)
  for (const url of [
    'http://openrouter.ai/api/v1',
    'https://openrouter.ai.evil.test/api/v1',
    'https://openrouter.ai/api/v2',
    'https://api.openrouter.example/api/v1',
    'https://api.fireworks.ai/inference/v1',
  ])
    assert.equal(isOpenRouterUrl(url), false, url)
})

test('sanitizing keeps a null cap and drops what is not a figure', () => {
  assert.deepEqual(
    sanitizeOpenRouterUsage({
      data: { limit: null, limit_remaining: null, limit_reset: 'yearly', usage: -1, byok_usage: 2 },
    }),
    { limit: null, limit_remaining: null, byok_usage: 2 },
  )
  assert.equal(sanitizeOpenRouterUsage({ data: [] }), undefined)
  assert.equal(sanitizeOpenRouterUsage(null), undefined)
})

test('the main-process reader can inspect and refuse a redirect after Chromium replaces fetch', async (t) => {
  const original = globalThis.fetch
  const { asked, deps } = answering(
    () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://redirect.example.test' },
      }),
  )
  const chromium = {
    fetch: () => Promise.reject(new Error('Redirect was cancelled')),
  } as unknown as Net

  globalThis.fetch = deps.fetchImpl
  routeFetchThroughChromium(chromium)
  t.after(() => {
    globalThis.fetch = original
    routeFetchThroughChromium(chromium)
    globalThis.fetch = original
  })

  assert.deepEqual(await readOpenRouterUsage(KEY, { fetchImpl: nodeFetch, now: () => now }), {
    ok: false,
    reason: 'unavailable',
  })
  assert.equal(asked.length, 1)
  assert.equal(asked[0].url, OPENROUTER_KEY_URL)
  assert.equal(asked[0].init?.redirect, 'manual')
})
