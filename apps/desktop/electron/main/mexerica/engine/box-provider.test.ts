/* eslint-disable sonarjs/no-hardcoded-ip -- DNS and TLS addresses are fixture data; no sockets dial them. */
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import { Duplex } from 'node:stream'
import { test } from 'node:test'
import tls from 'node:tls'

import { boxProviderFetch } from './box-provider.ts'

import type { TestContext } from 'node:test'

const target = { address: '8.8.8.8', family: 4 }
const origin = 'https://provider.example'
const fictionalKey = 'fixture-only'

function fakeTls(
  t: TestContext,
  {
    pin = target.address,
    peer = pin,
    authorized = true,
    port = 443,
    ready = true,
  }: { pin?: string; peer?: string; authorized?: boolean; port?: number; ready?: boolean } = {},
) {
  let request = ''
  const socket = Object.assign(
    new Duplex({
      // eslint-disable-next-line @typescript-eslint/no-empty-function -- Tests push response chunks.
      read() {},
      write(chunk: Buffer, _encoding, done) {
        request += chunk.toString()
        done()
      },
    }),
    { authorized, remoteAddress: peer, remotePort: port },
  )
  const connect = t.mock.method(tls, 'connect', (options: tls.ConnectionOptions) => {
    assert.equal(options.host, pin)
    assert.equal(options.port, 443)
    assert.equal(options.servername, 'provider.example')
    assert.equal(options.rejectUnauthorized, true)
    assert.ok(options.lookup)
    options.lookup('unexpected.example', { all: false }, (error) => assert.ok(error))
    const certificate = { subjectaltname: 'DNS:provider.example' } as tls.PeerCertificate

    assert.equal(options.checkServerIdentity?.(target.address, certificate), undefined)
    assert.equal(
      options
        .checkServerIdentity?.(target.address, {
          ...certificate,
          subjectaltname: 'DNS:wrong.example',
        })
        ?.message.includes('provider.example'),
      true,
    )
    if (ready) queueMicrotask(() => socket.emit('secureConnect'))

    return socket
  })

  return { connect, socket, request: () => request }
}

async function requestWritten(wire: ReturnType<typeof fakeTls>, expected: string) {
  for (let tries = 0; tries < 40 && !wire.request().includes(expected); tries++)
    await new Promise<void>((done) => setImmediate(done))

  assert.ok(wire.request().includes(expected))
}

test('rejects non-HTTPS, URL credentials and nonpublic literals before DNS or TLS', async (t) => {
  const lookup = t.mock.method(dns, 'lookup', () => assert.fail('must not resolve'))
  const connect = t.mock.method(tls, 'connect', () => assert.fail('must not dial'))

  for (const address of [
    'http://provider.example',
    'https://user@provider.example',
    'https://localhost',
    'https://127.0.0.1',
    'https://2130706433',
    'https://10.0.0.9',
    'https://172.31.0.9',
    'https://192.168.0.9',
    'https://169.254.169.254',
    'https://100.64.0.9',
    'https://[::1]',
    'https://[fd00::1]',
    'https://[fe80::1]',
    'https://[::ffff:127.0.0.1]',
    'https://[::ffff:100.64.0.9]',
    'https://[64:ff9b::7f00:1]',
  ]) {
    await assert.rejects(boxProviderFetch(address, {}), /public HTTPS/)
  }
  assert.equal(lookup.mock.callCount(), 0)
  assert.equal(connect.mock.callCount(), 0)
})

test('rejects DNS answers containing any nonpublic or mismatched address', async (t) => {
  let answers = [{ address: '10.0.0.9', family: 4 }]

  t.mock.method(dns, 'lookup', async () => answers)
  const connect = t.mock.method(tls, 'connect', () => assert.fail('must not dial'))

  for (const result of [
    answers,
    [target, { address: '::ffff:169.254.169.254', family: 6 }],
    [{ ...target, family: 6 }],
    [],
  ]) {
    answers = result
    await assert.rejects(boxProviderFetch(origin, {}), /public HTTPS/)
  }
  assert.equal(connect.mock.callCount(), 0)
})

test('pins a single DNS answer, preserves hostname verification and streams to a checked peer', async (t) => {
  let calls = 0

  t.mock.method(dns, 'lookup', async () => {
    calls++

    return calls === 1 ? [target] : [{ address: '10.0.0.9', family: 4 }]
  })
  const wire = fakeTls(t, { ready: false })
  const fetch = boxProviderFetch(`${origin}/api/chat?fixture=1`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${fictionalKey}`,
      Host: 'ignored.example',
      'Proxy-Authorization': 'not-for-the-origin',
    },
    body: '{"fixture":true}',
  })

  await new Promise<void>((done) => setImmediate(done))
  assert.equal(wire.connect.mock.callCount(), 1)
  assert.equal(wire.request(), '')
  wire.socket.emit('secureConnect')
  await requestWritten(wire, '{"fixture":true}')
  const sent = wire.request().toLowerCase()

  assert.ok(sent.startsWith('post /api/chat?fixture=1 http/1.1\r\n'))
  assert.ok(sent.includes('\r\nhost: provider.example\r\n'))
  assert.ok(sent.includes(`\r\nauthorization: bearer ${fictionalKey}\r\n`))
  assert.ok(!sent.includes('proxy-authorization'))
  assert.equal(calls, 1)
  assert.equal(wire.connect.mock.callCount(), 1)

  wire.socket.push(
    'HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: 11\r\n\r\nalpha',
  )
  const response = await fetch

  assert.ok(response.body)
  const reader = response.body.getReader()

  assert.equal(new TextDecoder().decode((await reader.read()).value), 'alpha')
  wire.socket.push(' beta!')
  assert.equal(new TextDecoder().decode((await reader.read()).value), ' beta!')
  assert.equal((await reader.read()).done, true)
})

test('normalizes a public IPv6 peer and honors caller cancellation of the response body', async (t) => {
  const pin = '2001:4860::1'

  t.mock.method(dns, 'lookup', async () => [{ address: pin, family: 6 }])
  const wire = fakeTls(t, { pin, peer: '2001:4860:0:0:0:0:0:1' })
  const fetch = boxProviderFetch(origin, {})

  await requestWritten(wire, '\r\n\r\n')
  wire.socket.push('HTTP/1.1 200 OK\r\nContent-Length: 99\r\n\r\nalpha')
  const { body } = await fetch

  assert.ok(body)
  const reader = body.getReader()

  await reader.read()
  await reader.cancel()
  assert.ok(wire.socket.destroyed)
})

for (const options of [
  { peer: '10.0.0.9' },
  { peer: '8.8.4.4' },
  { port: 444 },
  { authorized: false },
]) {
  test(`refuses a mismatched or unverified TLS peer (${Object.keys(options)[0]})`, async (t) => {
    t.mock.method(dns, 'lookup', async () => [target])
    const wire = fakeTls(t, options)

    await assert.rejects(
      boxProviderFetch(origin, { headers: { Authorization: fictionalKey } }),
      /public HTTPS/,
    )
    assert.equal(wire.request(), '')
  })
}

test('never follows a redirect, even if the caller requests it', async (t) => {
  const lookup = t.mock.method(dns, 'lookup', async () => [target])
  const wire = fakeTls(t)
  const fetch = boxProviderFetch(origin, { redirect: 'follow' })

  await requestWritten(wire, '\r\n\r\n')
  wire.socket.push(
    'HTTP/1.1 302 Found\r\nLocation: https://other.example/\r\nContent-Length: 0\r\n\r\n',
  )
  await assert.rejects(fetch, /redirect/i)
  assert.equal(lookup.mock.callCount(), 1)
  assert.equal(wire.connect.mock.callCount(), 1)
})

test('rejects an unexpected protocol upgrade rather than leaving the request pending', async (t) => {
  t.mock.method(dns, 'lookup', async () => [target])
  const wire = fakeTls(t)
  const fetch = boxProviderFetch(origin, {})

  await requestWritten(wire, '\r\n\r\n')
  wire.socket.push(
    'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: fixture\r\n\r\n',
  )
  await assert.rejects(fetch, /public HTTPS/)
  assert.equal(wire.socket.destroyed, true)
})

test('requests an uncompressed response and rejects an unsupported encoding', async (t) => {
  t.mock.method(dns, 'lookup', async () => [target])
  const wire = fakeTls(t)
  const fetch = boxProviderFetch(origin, { headers: { 'Accept-Encoding': 'gzip' } })

  await requestWritten(wire, 'accept-encoding: identity')
  wire.socket.push('HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: 0\r\n\r\n')
  await assert.rejects(fetch, /unsupported content encoding/)
})

test('aborts during DNS, TLS and an open response without forwarding credentials again', async (t) => {
  let finishLookup!: (answers: (typeof target)[]) => void
  let answer = new Promise<(typeof target)[]>((resolve) => {
    finishLookup = resolve
  })

  t.mock.method(dns, 'lookup', async () => answer)
  const dnsAbort = new AbortController()
  const pendingDns = boxProviderFetch(origin, { signal: dnsAbort.signal })

  dnsAbort.abort()
  await assert.rejects(pendingDns, { name: 'AbortError' })
  finishLookup([target])
  answer = Promise.resolve([target])

  const tlsAbort = new AbortController()
  const wire = fakeTls(t, { ready: false })
  const pendingTls = boxProviderFetch(origin, { signal: tlsAbort.signal })

  for (let tries = 0; tries < 40 && wire.connect.mock.callCount() === 0; tries++)
    await new Promise<void>((done) => setImmediate(done))
  assert.equal(wire.connect.mock.callCount(), 1)
  tlsAbort.abort()
  await assert.rejects(pendingTls, { name: 'AbortError' })
  assert.equal(wire.socket.destroyed, true)
  assert.equal(wire.request(), '')

  wire.connect.mock.restore()
  const bodyAbort = new AbortController()
  const streaming = fakeTls(t)
  const pendingBody = boxProviderFetch(origin, { signal: bodyAbort.signal })

  await requestWritten(streaming, '\r\n\r\n')
  streaming.socket.push('HTTP/1.1 200 OK\r\nContent-Length: 99\r\n\r\nalpha')
  const { body } = await pendingBody

  assert.ok(body)
  const reader = body.getReader()

  await reader.read()
  const next = reader.read()

  bodyAbort.abort()
  await assert.rejects(next)
  assert.equal(streaming.socket.destroyed, true)
})
