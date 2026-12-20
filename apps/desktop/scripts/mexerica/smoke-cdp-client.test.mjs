// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

import { connectCdp, discoverRenderer, LOOPBACK } from './smoke-cdp-client.mjs'

const MAIN_URL = 'app://./index.html?mode=offline#login'
const deadline = (ms = 2000) => performance.now() + ms

function frame(opcode, data) {
  const body = Buffer.from(data)
  if (body.length < 126) return Buffer.concat([Buffer.from([0x80 | opcode, body.length]), body])
  const header = Buffer.alloc(4)
  header[0] = 0x80 | opcode
  header[1] = 126
  header.writeUInt16BE(body.length, 2)
  return Buffer.concat([header, body])
}

function readFrames(socket, head, onCommand) {
  let buffer = head
  const peer = {
    send(message) {
      socket.write(frame(1, JSON.stringify(message)))
    },
    disconnect() {
      socket.destroy()
    },
  }
  function read(chunk) {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 15
      let size = buffer[1] & 127
      const offset = size === 126 ? 4 : 2
      if (buffer.length < offset) return
      if (size === 126) size = buffer.readUInt16BE(2)
      if (buffer.length < offset + 4 + size) return
      const key = buffer.subarray(offset, offset + 4)
      const data = buffer
        .subarray(offset + 4, offset + 4 + size)
        .map((byte, index) => byte ^ key[index % 4])
      buffer = buffer.subarray(offset + 4 + size)
      if (opcode === 8) socket.end(frame(8, data))
      if (opcode === 1) onCommand(JSON.parse(data.toString()), peer)
    }
  }
  socket.on('data', read)
  read(Buffer.alloc(0))
}

export function fakeCdpServer({ respond, onCommand = () => {}, hangHandshake = false } = {}) {
  const sockets = new Set()
  const server = createServer((req, res) => {
    if (respond) respond(req, res, target())
    else res.end(JSON.stringify([target()]))
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('error', () => {})
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('upgrade', (req, socket, head) => {
    if (hangHandshake) {
      socket.on('end', () => socket.destroy())
      socket.on('data', () => {})
      socket.resume()
      return
    }
    const hash = createHash('sha1')
      .update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64')
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ${hash}\r\n\r\n`,
    )
    readFrames(socket, head, onCommand)
  })
  function target() {
    return {
      id: 'smoke',
      type: 'page',
      url: MAIN_URL,
      webSocketDebuggerUrl: `ws://${LOOPBACK}:${server.address().port}/devtools/page/smoke`,
    }
  }
  return {
    async listen(port = 0) {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, LOOPBACK, resolve)
      })
      return server.address().port
    },
    target,
    get activeConnections() {
      return sockets.size
    },
    async close() {
      for (const socket of sockets) socket.destroy()
      if (server.listening) await new Promise((resolve) => server.close(resolve))
    },
  }
}

async function fixture(t, options) {
  const server = fakeCdpServer(options)
  t.after(() => server.close())
  const port = await server.listen()
  return { server, port, url: server.target().webSocketDebuggerUrl }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  test('discovery retries connection refusal and an empty list, then selects the packaged page', async (t) => {
    const reservation = fakeCdpServer()
    const port = await reservation.listen()
    await reservation.close()
    let requests = 0
    const server = fakeCdpServer({
      respond(_req, res, target) {
        const noise = [
          { ...target, type: 'worker' },
          { ...target, url: 'devtools://devtools/inspector.html' },
          { ...target, url: 'about:blank' },
          { ...target, url: 'app://./auxiliary.html' },
          { ...target, url: 'http://127.0.0.1/index.html' },
          { ...target, url: 'app://other/index.html' },
        ]
        res.end(JSON.stringify(++requests === 1 ? [] : [...noise, target]))
      },
    })
    t.after(() => server.close())
    const discovery = discoverRenderer({ port, deadline: deadline() })
    await delay(100)
    await server.listen(port)
    assert.equal(await discovery, server.target().webSocketDebuggerUrl)
    assert.equal(requests, 2)
  })

  test('an HTTP development renderer never satisfies discovery', async (t) => {
    const { port } = await fixture(t, {
      respond: (_req, res, target) =>
        res.end(JSON.stringify([{ ...target, url: 'http://127.0.0.1:5173/index.html' }])),
    })
    // A request still open at the deadline ends on its own timeout, which is capped at the time left.
    await assert.rejects(
      discoverRenderer({ port, deadline: deadline(100) }),
      /deadline exceeded|CDP discovery HTTP timed out/u,
    )
  })

  for (const [name, change, error] of [
    [
      'external WebSocket',
      (target) => [
        { ...target, webSocketDebuggerUrl: 'ws://example.invalid:9999/devtools/page/smoke' },
      ],
      /Invalid renderer WebSocket/u,
    ],
    [
      'wrong WebSocket port',
      (target) => [{ ...target, webSocketDebuggerUrl: 'ws://127.0.0.1:1/devtools/page/smoke' }],
      /Invalid renderer WebSocket/u,
    ],
    [
      'ambiguous pages',
      (target) => [target, { ...target, id: 'second' }],
      /Multiple packaged renderer/u,
    ],
  ]) {
    test(`discovery rejects ${name}`, async (t) => {
      const { port } = await fixture(t, {
        respond: (_req, res, target) => res.end(JSON.stringify(change(target))),
      })
      await assert.rejects(discoverRenderer({ port, deadline: deadline() }), error)
    })
  }

  for (const [name, respond, error] of [
    ['HTTP error', (_req, res) => res.writeHead(503).end(), /HTTP status/u],
    [
      'malformed HTTP',
      (req) => req.socket.end('invalid status line\r\n\r\n'),
      { code: 'HPE_INVALID_CONSTANT' },
    ],
    ['malformed JSON', (_req, res) => res.end('['), /Invalid CDP discovery JSON/u],
    ['wrong JSON shape', (_req, res) => res.end('{}'), /Invalid CDP discovery JSON/u],
    ['oversized payload', (_req, res) => res.end(' '.repeat(256 * 1024 + 1)), /payload too large/u],
    ['hanging HTTP', () => {}, /HTTP timed out/u],
  ]) {
    test(`discovery rejects ${name}`, async (t) => {
      const { port } = await fixture(t, { respond })
      await assert.rejects(discoverRenderer({ port, deadline: deadline(400) }), error)
    })
  }

  test('handshake timeout closes the pending WebSocket connection', async (t) => {
    const { server, port, url } = await fixture(t, { hangHandshake: true })
    await assert.rejects(connectCdp({ url, port, deadline: deadline(150) }), /handshake timed out/u)
    for (let i = 0; i < 20 && server.activeConnections; i++) await delay(10)
    assert.equal(server.activeConnections, 0)
  })

  test('correlates out-of-order responses and an event interleaved between commands', async (t) => {
    let first
    const { server, port, url } = await fixture(t, {
      onCommand(command, peer) {
        if (!first) {
          first = command.id
          return
        }
        peer.send({ id: command.id, result: { name: command.method } })
        peer.send({ method: 'Page.loadEventFired' })
        peer.send({ id: first, result: { name: 'First' } })
      },
    })
    const client = await connectCdp({ url, port, deadline: deadline() })
    t.after(() => client.close())
    const events = []
    client.onEvent((event) => events.push(event.method))
    assert.deepEqual(await Promise.all([client.send('First'), client.send('Second')]), [
      { name: 'First' },
      { name: 'Second' },
    ])
    assert.deepEqual(events, ['Page.loadEventFired'])
    client.close()
    client.close()
    await assert.rejects(client.send('AfterClose'), /connection closed/u)
    for (let i = 0; i < 20 && server.activeConnections; i++) await delay(10)
    assert.equal(server.activeConnections, 0)
  })

  test('reports explicit protocol errors and times out commands independently', async (t) => {
    const { port, url } = await fixture(t, {
      onCommand(command, peer) {
        if (command.method === 'Reject')
          peer.send({ id: command.id, error: { code: -1, message: 'fixture' } })
        if (command.method === 'Pass') peer.send({ id: command.id, result: {} })
      },
    })
    const client = await connectCdp({ url, port, deadline: deadline(), commandTimeout: 80 })
    t.after(() => client.close())
    await assert.rejects(client.send('Reject'), /CDP rejected Reject/u)
    await assert.rejects(client.send('Hang'), /CDP command timed out \(Hang\)/u)
    assert.deepEqual(await client.send('Pass'), {})
  })

  test('disconnect and explicit close reject pending commands', async (t) => {
    const { port, url } = await fixture(t, {
      onCommand(command, peer) {
        if (command.method === 'Drop') peer.disconnect()
      },
    })
    const client = await connectCdp({ url, port, deadline: deadline() })
    await Promise.all([
      assert.rejects(client.send('Pending'), /disconnected/u),
      assert.rejects(client.send('Drop'), /disconnected/u),
    ])
    const second = await connectCdp({ url, port, deadline: deadline() })
    const pending = second.send('Pending')
    second.close()
    await assert.rejects(pending, /connection closed/u)
  })
}
