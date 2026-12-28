import { createServer } from 'node:http2'

import { afterEach, beforeEach, expect, test } from 'bun:test'

import { http2Transport } from './apns'

import type { Http2Server, ServerHttp2Session, ServerHttp2Stream } from 'node:http2'
import type { AddressInfo } from 'node:net'

const TIMEOUT_MS = 400
const LOST = 'APNs request timed out'

let server: Http2Server
let host = ''
let connections: ServerHttp2Session[] = []
// A connection that died without closing: it takes pushes and never answers.
let dead: ServerHttp2Session | undefined

beforeEach(async () => {
  connections = []
  dead = undefined
  server = createServer()
  server.on('session', (session) => connections.push(session))
  server.on('stream', (stream: ServerHttp2Stream, headers) => {
    if (stream.session === dead || headers['x-lost']) return
    setTimeout(
      () => {
        stream.respond({ ':status': 200 })
        stream.end()
      },
      Number(headers['x-delay'] ?? 0),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  host = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
})

afterEach(() => {
  server.close()
})

const push = (headers: Record<string, string> = {}) =>
  http2Transport(host, { ':path': '/3/device/a', ...headers }, '{}', TIMEOUT_MS).then(
    (response) => response.status,
    (error: unknown) => (error as Error).message,
  )

test('pushes that keep coming move once to a new connection when theirs goes silent', async () => {
  await push()
  dead = connections[0]
  const sent: Promise<string | number>[] = []

  for (let i = 0; i < 12; i++) {
    sent.push(push())
    await Bun.sleep(TIMEOUT_MS / 4)
  }
  const results = await Promise.all(sent)

  expect(results[0]).toBe(LOST)
  expect(results.slice(-6)).toEqual(Array(6).fill(200))
  expect(connections).toHaveLength(2)
})

test('an answered push leaves its connection open for the next one', async () => {
  await push()
  await Bun.sleep(TIMEOUT_MS * 2)
  await push()

  expect(connections).toHaveLength(1)
})

test('a push that times out does not cut the ones still being answered', async () => {
  const lost = push({ 'x-lost': '1' })

  await Bun.sleep(TIMEOUT_MS / 2)
  const slow = push({ 'x-delay': '300' })

  expect(await lost).toBe(LOST)
  expect(await slow).toBe(200)
})
