// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'

import { compatibleBaseUrl, startCompatibleProviderBridge } from './compatible-provider-bridge.ts'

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
