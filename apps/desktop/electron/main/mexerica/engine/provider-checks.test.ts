import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { providerChecks } from './provider-checks.ts'

import type { RequestListener } from 'node:http'
import type { TestContext } from 'node:test'

const apiKey = 'synthetic-provider-check'
const protocol = 'openai-chat'

async function local(t: TestContext, listener: RequestListener) {
  const server = createServer(listener)

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()

  assert(address && typeof address !== 'string')

  return `http://127.0.0.1:${address.port}/v1/`
}

for (const shape of ['openai-chat', 'anthropic-messages'] as const) {
  test(`${shape} lists only returned IDs and checks the key independently`, async (t) => {
    const calls: boolean[] = []
    let anonymous = 403
    const baseUrl = await local(t, (request, response) => {
      assert.equal(request.method, 'GET')
      assert.equal(request.url, '/v1/models')
      const { authorization, 'x-api-key': key, 'anthropic-version': version } = request.headers
      const keyed = authorization !== undefined || key !== undefined

      calls.push(keyed)
      if (shape === 'anthropic-messages') {
        assert.equal(version, '2023-06-01')
        assert.equal(authorization, undefined)
        if (keyed) assert.equal(key, apiKey)
      } else {
        assert.equal(key, undefined)
        if (keyed) assert.equal(authorization, `Bearer ${apiKey}`)
      }
      const data = [
        { id: 'vendor/a' },
        { id: 'vendor/a' },
        { id: 'vendor/b:trial' },
        { id: apiKey },
        { id: Buffer.from(apiKey).toString('base64url') },
        { id: 'not an id' },
        { id: 21 },
      ]

      response.writeHead(keyed ? 200 : anonymous).end(JSON.stringify({ data }))
    })
    const input = { baseUrl, protocol: shape, apiKey }

    assert.deepEqual(await providerChecks('list', input, t.signal), {
      status: 'ok',
      models: ['vendor/a', 'vendor/b:trial'],
    })
    assert.deepEqual(calls, [true])
    assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'ok' })
    assert.deepEqual(calls, [true, true, false])
    anonymous = 200
    assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'unverified' })
    anonymous = 503
    assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'api' })
    assert.deepEqual(calls, [true, true, false, true, false, true, false])
  })
}

test('refusals and redirects never forward the key or echo an error body', async (t) => {
  let calls = 0
  let status = 401
  const baseUrl = await local(t, (request, response) => {
    calls++
    assert.equal(request.url, '/v1/models')
    response.writeHead(status, { location: '/elsewhere' }).end(apiKey)
  })
  const input = { baseUrl, protocol, apiKey } as const

  for (const action of ['list', 'key'] as const) {
    for (status of [401, 403])
      assert.deepEqual(await providerChecks(action, input, t.signal), { status: 'key' })
    status = 307
    assert.deepEqual(await providerChecks(action, input, t.signal), { status: 'api' })
  }
  assert.equal(calls, 6)
})

test('empty catalogs stay empty and malformed or oversized responses fail', async (t) => {
  let body = JSON.stringify({ data: [] })
  const baseUrl = await local(t, (_, response) => response.end(body))
  const input = { baseUrl, protocol, apiKey } as const
  const list = () => providerChecks('list', input, t.signal)

  assert.deepEqual(await list(), { status: 'ok', models: [] })
  body = JSON.stringify({ data: Array.from({ length: 1001 }, (_, id) => ({ id: String(id) })) })
  assert.equal((await list()).models?.length, 1000)
  body = JSON.stringify({ data: [], padding: 'x'.repeat(1024 * 1024) })
  assert.deepEqual(await list(), { status: 'api' })
  body = JSON.stringify({ error: apiKey })
  assert.deepEqual(await list(), { status: 'api' })
  body = '<html>'
  assert.deepEqual(await list(), { status: 'api' })
})

test('cancellation and invalid settings make no requests', async (t) => {
  let calls = 0
  const baseUrl = await local(t, (_, response) => {
    calls++
    response.end()
  })
  const input = { baseUrl, protocol, apiKey } as const

  assert.deepEqual(await providerChecks('key', input, AbortSignal.abort()), {
    status: 'unreached',
  })
  const bad = { ...input, baseUrl: baseUrl + '?query' }

  assert.deepEqual(await providerChecks('list', bad, t.signal), { status: 'api' })
  assert.deepEqual(await providerChecks('key', { ...input, apiKey: '' }, t.signal), {
    status: 'key',
  })
  assert.equal(calls, 0)
})

test('OpenRouter proves a key only on its dedicated route, independently of listing', async (t) => {
  const baseUrl = 'https://openrouter.ai/api/v1/'
  const input = { baseUrl, protocol, apiKey } as const
  const calls: string[] = []
  let status = 401

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(url)
    assert.equal(init.method ?? 'GET', 'GET')
    assert.equal(init.redirect, 'manual')
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`)
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'fixture' }] })
    if (!status) throw new Error('offline')

    return new Response(null, { status })
  })
  const key = () => providerChecks('key', input, t.signal)

  assert.deepEqual(await key(), { status: 'key' })
  status = 200
  assert.deepEqual(await key(), { status: 'ok' })
  status = 307
  assert.deepEqual(await key(), { status: 'api' })
  status = 0
  assert.deepEqual(await key(), { status: 'unreached' })
  assert.deepEqual(await providerChecks('list', input, t.signal), {
    status: 'ok',
    models: ['fixture'],
  })
  assert.deepEqual(calls, [...Array<string>(4).fill(baseUrl + 'key'), baseUrl + 'models'])
})

test('a provider error returned with HTTP success cannot validate a key', async (t) => {
  let body = '<html>Sign in</html>'
  const baseUrl = await local(t, (request, response) => {
    response.writeHead(request.headers.authorization ? 200 : 401).end(body)
  })
  const input = { baseUrl, protocol, apiKey } as const

  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'api' })
  body = JSON.stringify({ error: 'unavailable' })
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'api' })
})
