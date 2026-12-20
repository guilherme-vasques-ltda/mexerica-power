// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'

import { compatibleBaseUrl, startCompatibleProviderBridge } from './compatible-provider-bridge.ts'

test('Responses is confined to the official key, approved model and stateless function calls', async (t) => {
  const baseUrl = 'https://api.openai.com/v1'
  const protocol = 'openai-responses'
  const key = 'sk-synthetic-bridge-fixture'
  let activeKey = key
  let reads = 0
  const connection = {
    protocol,
    models: ['approved'],
    key: async () => {
      reads++

      return activeKey
    },
  } as const

  for (const wrong of [
    'https://api.openai.com/v2',
    'https://api.openai.com:3443/v1',
    'https://openai.azure.com/v1',
    'https://api.openai.com.example.invalid/v1',
  ])
    await assert.rejects(startCompatibleProviderBridge({ ...connection, baseUrl: wrong }))
  const bridge = await startCompatibleProviderBridge({ ...connection, baseUrl })
  const localFetch = fetch
  let upstream = 0
  let status = 200
  const frames = [
    { type: 'response.output_text.delta', output_index: 0, delta: key.slice(0, 7) },
    { type: 'response.refusal.delta', output_index: 1, delta: key.slice(7) },
  ]

  t.after(() => bridge.close())
  t.mock.method(globalThis, 'fetch', (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    if (String(url).startsWith(bridge.origin + '/')) return localFetch(url, options)
    upstream++
    assert.equal(url, baseUrl + '/responses')
    assert.equal(options?.redirect, 'manual')
    assert.equal(new Headers(options?.headers).get('x-model-call-id'), null)

    return Promise.resolve(
      new Response(frames.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
        status,
        headers: {
          'content-type': 'text/event-stream',
          location: 'https://example.invalid/v1/responses',
        },
      }),
    )
  })
  const ticket = bridge.localSession()
  const post = (override = {}, route = '/responses', credential = ticket) =>
    localFetch(bridge.origin + route, {
      method: 'POST',
      headers: { authorization: `Bearer ${credential}` },
      body: JSON.stringify({ model: 'approved', store: false, ...override }),
    })

  assert.equal((await post({}, '/responses', 'unissued')).status, 401)
  assert.equal((await post({}, '/chat/completions')).status, 404)
  for (const blocked of [
    { model: 'another' },
    { store: true },
    { background: true },
    { conversation: 'conv_fixture' },
    { previous_response_id: 'resp_fixture' },
    { tools: [{ type: 'image_generation' }] },
  ])
    assert.equal((await post(blocked)).status, 400)
  assert.equal(reads, 0)
  activeKey = 'synthetic-subscription-token'
  assert.equal((await post()).status, 403)
  assert.equal(upstream, 0)
  activeKey = key
  status = 307
  const redirect = await post()

  assert.equal(redirect.status, 502)
  assert.equal(redirect.headers.get('location'), null)
  assert.equal(redirect.headers.get('x-model-call-id'), null)
  assert.equal(upstream, 1)
  status = 200
  await assert.rejects(post().then((reply) => reply.text()))
  assert.equal(upstream, 2)
})

test('compatible providers accept HTTPS and loopback HTTP only, without credentials or query strings', () => {
  assert.equal(compatibleBaseUrl('http://localhost:8765/v1/'), 'http://localhost:8765/v1')
  for (const url of [
    'http://example.invalid/v1',
    'https://user:password@example.invalid/v1',
    'https://example.invalid/v1?route=other',
    'https://example.invalid/v1#fragment',
  ]) {
    assert.throws(() => compatibleBaseUrl(url))
  }
})

test('only the official Responses bridge can count the approved input with its live key', async (t) => {
  const baseUrl = 'https://api.openai.com/v1'
  const route = '/responses/input_tokens'
  let key: string | null = 'sk-local-count-fixture'
  const connection = { baseUrl, models: ['fixture'], key: async () => key }
  const official = await startCompatibleProviderBridge({
    ...connection,
    protocol: 'openai-responses',
  })
  const legacy = await startCompatibleProviderBridge({ ...connection, protocol: 'openai-chat' })
  const localFetch = fetch
  let calls = 0
  const body = {
    model: 'fixture',
    input: [{ role: 'user', content: 'Only this request.' }],
    tools: [{ type: 'function', name: 'demo' }],
    parallel_tool_calls: false,
    truncation: 'disabled',
  }
  const expected = { object: 'response.input_tokens', input_tokens: 123 }

  t.after(() => {
    official.close()
    legacy.close()
  })
  t.mock.method(globalThis, 'fetch', (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    calls++
    assert.equal(url, baseUrl + route)
    assert.equal(options?.redirect, 'manual')
    assert.equal(new Headers(options.headers).get('authorization'), `Bearer ${key}`)
    assert.ok(typeof options.body === 'string')
    assert.deepEqual(JSON.parse(options.body), body)

    return Promise.resolve(Response.json(expected))
  })
  const ticket = official.localSession()
  const post = (payload: unknown = body, auth = ticket, origin = official.origin) =>
    localFetch(origin + route, {
      method: 'POST',
      headers: { authorization: `Bearer ${auth}` },
      body: JSON.stringify(payload),
    })

  assert.equal((await post(body, 'not-a-session')).status, 401)
  assert.equal((await post(body, legacy.localSession(), legacy.origin)).status, 404)
  for (const patch of [
    { model: 'wrong' },
    { conversation: 'conv_fixture' },
    { previous_response_id: 'resp_fixture' },
    { max_output_tokens: 10 },
    { input: [{ type: 'item_reference', id: 'msg_fixture' }] },
    { input: [{ role: 'user', content: [{ type: 'input_video', video_url: 'demo' }] }] },
    { input: [{ role: 'user', content: [{ type: 'input_file', file_data: 'synthetic' }] }] },
    { input: [{ role: 'user', content: [{ type: 'input_audio', audio_url: 'synthetic' }] }] },
    { tools: [{ type: 'web_search' }] },
  ])
    assert.equal((await post({ ...body, ...patch })).status, 400)
  assert.equal(calls, 0)
  assert.deepEqual(await (await post()).json(), expected)
  key = null
  assert.equal((await post()).status, 403)
  assert.equal(calls, 1)
})

for (const protocol of ['openai-chat', 'anthropic-messages'] as const) {
  test(`${protocol}: scopes requests and streams without following redirects`, async (t) => {
    const server = async (listener: Parameters<typeof createServer>[1]) => {
      const peer = createServer(listener)

      await new Promise<void>((resolve) => peer.listen(0, '127.0.0.1', resolve))
      t.after(() => {
        peer.close()
        peer.closeAllConnections()
      })
      const address = peer.address()

      assert(address && typeof address !== 'string')

      return `http://127.0.0.1:${address.port}`
    }

    let unexpected = 0
    const other = await server((_request, response) => {
      unexpected++
      response.end()
    })
    const anthropic = protocol === 'anthropic-messages'
    const route = anthropic ? '/messages' : '/chat/completions'
    const key = 'synthetic-fixture-key'
    let currentKey: string | null = key
    let mode: 'stream' | 'redirect' | 'error' | 'echo' | 'reason' | 'leak' | 'escaped' = 'stream'
    let echo = ''
    let echoType = 'text/event-stream'
    let seen: {
      path?: string
      credential?: string | string[]
      version?: string | string[]
    } | null = null
    const upstream = await server((request, response) => {
      seen = {
        path: request.url,
        credential: request.headers[anthropic ? 'x-api-key' : 'authorization'],
        version: request.headers['anthropic-version'],
      }
      request.resume()
      if (mode === 'redirect') return response.writeHead(307, { location: other }).end()
      if (mode === 'error') return response.writeHead(401).end(key)
      if (mode === 'escaped') {
        return response
          .writeHead(404, { 'content-type': 'application/json' })
          .end(`{"error":{"message":"bad key ${leaked}"}}`)
      }
      if (mode === 'reason' || mode === 'leak') {
        const message = mode === 'reason' ? 'no tool use for this model' : `bad key ${key}`

        return response
          .writeHead(404, { 'content-type': 'application/json' })
          .end(JSON.stringify({ error: { message } }))
      }
      if (mode === 'echo') {
        response.writeHead(200, { 'content-type': echoType })
        response.write(echo.slice(0, 17))

        return setImmediate(() => response.end(echo.slice(17)))
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write('data: {"part":"first"}\n\n')
      setImmediate(() => response.end('data: {"part":"second"}\n\n'))
    })
    const bridge = await startCompatibleProviderBridge({
      protocol,
      baseUrl: `${upstream}/v1`,
      models: ['model-a'],
      key: async () => currentKey,
    })

    t.after(() => bridge.close())
    assert.equal(new URL(bridge.origin).hostname, '127.0.0.1')

    const authorization = `Bearer ${bridge.control}`
    const mint = async () => {
      const controller = new AbortController()
      const response = await fetch(`${bridge.origin}/session`, {
        method: 'POST',
        headers: { authorization },
        signal: controller.signal,
      })

      assert.equal(response.status, 201)
      const reader = response.body!.getReader()
      let line = ''

      while (!line.includes('\n')) {
        const next = await reader.read()

        assert(!next.done)
        line += Buffer.from(next.value).toString()
      }

      return { ...(JSON.parse(line) as { token: string }), close: () => controller.abort() }
    }
    const lease = await mint()
    const { token: session } = lease
    const { token: second } = await mint()

    assert.notEqual(session, second)
    const request = (credential: string, model = 'model-a', destination = route) =>
      fetch(bridge.origin + destination, {
        method: 'POST',
        headers: anthropic
          ? { 'x-api-key': credential, 'x-untrusted': key }
          : { authorization: `Bearer ${credential}`, 'x-untrusted': key },
        body: JSON.stringify({ model, stream: true }),
      })

    assert.equal((await request('invalid')).status, 401)
    assert.equal((await request(bridge.control)).status, 401)
    assert.equal((await request(session, 'not-allowed')).status, 400)
    assert.equal((await request(session, 'model-a', '/models')).status, 404)
    assert.equal(seen, null)
    const response = await request(session)

    assert.equal(response.headers.get('content-type'), 'text/event-stream')
    assert.equal(await response.text(), 'data: {"part":"first"}\n\ndata: {"part":"second"}\n\n')
    assert.deepEqual(seen, {
      path: `/v1${route}`,
      credential: anthropic ? key : `Bearer ${key}`,
      version: anthropic ? '2023-06-01' : undefined,
    })

    mode = 'redirect'
    const redirect = await request(session)

    assert.equal(redirect.status, 502)
    assert.equal(redirect.headers.get('location'), null)
    assert.equal(unexpected, 0)

    mode = 'error'
    const error = await request(session)

    assert.equal(error.status, 401)
    assert(!(await error.text()).includes(key))

    const hex = (char: string) => char.charCodeAt(0).toString(16).padStart(4, '0')
    const escape = (text: string, upper = false) =>
      Array.from(text, (c) => `\\u${upper ? hex(c).toUpperCase() : hex(c)}`).join('')
    const partialEscape = key.slice(0, 3) + escape(key.slice(3))
    const upperEscape = escape(key, true)
    let leaked = ''

    mode = 'reason'
    const logged: string[] = []
    const warn = console.warn

    console.warn = (line: string) => logged.push(line)
    try {
      assert.equal((await request(session)).status, 404)
      mode = 'leak'
      assert.equal((await request(session)).status, 404)
      for (const written of [partialEscape, upperEscape]) {
        leaked = written
        mode = 'escaped'
        assert.equal((await request(session)).status, 404)
      }
    } finally {
      console.warn = warn
    }
    assert.deepEqual(logged, [
      'Compatible provider answered 404: no tool use for this model',
      'Compatible provider answered 404.',
      'Compatible provider answered 404.',
      'Compatible provider answered 404.',
    ])

    mode = 'echo'
    const escaped = Array.from(
      key,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
    ).join('')
    const base64 = Buffer.from(key).toString('base64')
    const percent = Array.from(key, (char) => `%${char.charCodeAt(0).toString(16)}`).join('')

    for (const type of ['application/json', 'text/event-stream']) {
      echoType = type
      for (const value of [key, escaped, base64, percent]) {
        const body = `{"text":"${value}"}`

        echo = type === 'text/event-stream' ? `data: ${body}\n\n` : body
        await assert.rejects(request(session).then((answer) => answer.text()))
      }
    }
    echoType = 'application/json'
    echo = `{"text":"${escaped}","text":"replacement"}`
    await assert.rejects(request(session).then((answer) => answer.text()))

    echoType = 'text/event-stream'
    const delta = (part: string, index = 0) =>
      anthropic
        ? { type: 'content_block_delta', index, delta: { type: 'text_delta', text: part } }
        : { choices: [{ index, delta: { content: part } }] }
    const frame = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`

    for (const parts of [
      [key.slice(0, 8), key.slice(8)],
      [key.slice(0, 7), key.slice(7, 14), key.slice(14)],
    ]) {
      echo = parts.map((part) => frame(delta(part))).join('')
      await assert.rejects(request(session).then((answer) => answer.text()))
      echo = parts.map((part, index) => frame(delta(part, index + 1))).join('')
      await assert.rejects(request(session).then((answer) => answer.text()))
    }
    echo = [base64.slice(0, 7), base64.slice(7, 14), base64.slice(14)]
      .map((part, index) => frame(delta(part, index + 1)))
      .join('')
    await assert.rejects(request(session).then((answer) => answer.text()))
    if (anthropic) {
      echo =
        frame({
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: key.slice(0, 7) },
        }) + frame(delta(key.slice(7)))
      await assert.rejects(request(session).then((answer) => answer.text()))
      for (const parts of [
        [key.slice(0, 8), key.slice(8)],
        [key.slice(0, 7), key.slice(7, 14), key.slice(14)],
      ]) {
        echo = parts
          .map((part, index) =>
            [
              frame({
                type: 'content_block_start',
                index,
                content_block: { type: 'text', text: index > 0 ? 'not emitted by the SDK' : '' },
              }),
              frame(delta(part, index)),
              frame({ type: 'content_block_stop', index }),
            ].join(''),
          )
          .join('')
        await assert.rejects(request(session).then((answer) => answer.text()))
      }
    }

    lease.close()
    mode = 'stream'
    for (let attempt = 0; attempt < 20; attempt++) {
      const revoked = await request(session)

      if (revoked.status === 401) break
      await revoked.body?.cancel()
      await setTimeout(10)
    }
    assert.equal((await request(session)).status, 401)
    assert.equal((await request(second)).status, 200)
    currentKey = null
    assert.equal((await request(second)).status, 403)
  })
}
