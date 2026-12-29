import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { mexericaKeptFetch } from './mexerica/kept-fetch.mjs'

/** A server that counts its connections, and those it has can go silent (`hang`). */
async function origin(t, port = 0) {
  const state = { connections: 0, sockets: [], hang: new Set() }
  const server = http.createServer((request, response) => {
    if (!state.hang.has(request.socket)) response.writeHead(304).end()
  })

  server.keepAliveTimeout = 120_000
  server.on('connection', (socket) => {
    state.connections += 1
    state.sockets.push(socket)
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  state.port = server.address().port
  state.url = `http://127.0.0.1:${String(state.port)}/skills`
  state.close = async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  t.after(() => server.listening && state.close())

  return state
}

const ask = async (keptFetch, url, timeoutMs = 5_000) => {
  const response = await keptFetch(url, {
    headers: { 'if-none-match': '"r1"' },
    signal: AbortSignal.timeout(timeoutMs),
  })

  // The connection is free again a moment after its answer.
  await sleep(20)

  return response
}

test('a turn after a pause Node would drop the connection in reuses it', async (t) => {
  const server = await origin(t)
  const keptFetch = mexericaKeptFetch()

  assert.equal((await ask(keptFetch, server.url)).status, 304)
  await sleep(6_000)
  assert.equal((await ask(keptFetch, server.url)).status, 304)
  assert.equal(server.connections, 1)
})

test('a connection that went silent costs half a second, and is not used again', async (t) => {
  const server = await origin(t)
  const keptFetch = mexericaKeptFetch()

  await ask(keptFetch, server.url)
  server.hang.add(server.sockets[0])
  const started = performance.now()

  assert.equal((await ask(keptFetch, server.url)).status, 304)
  const took = performance.now() - started

  assert.ok(took > 400 && took < 2_000, String(took))
  assert.equal(server.sockets[0].destroyed, true)
  assert.equal((await ask(keptFetch, server.url)).status, 304)
})

test('a connection opened in place of a silent one can go silent too', async (t) => {
  const server = await origin(t)
  const keptFetch = mexericaKeptFetch()

  await ask(keptFetch, server.url)
  for (const turn of [1, 2]) {
    for (const socket of server.sockets) server.hang.add(socket)
    assert.equal((await ask(keptFetch, server.url)).status, 304, `turn ${String(turn)}`)
  }
})

test('a killed connection and a restarted server do not fail the question', async (t) => {
  const server = await origin(t)
  const keptFetch = mexericaKeptFetch()

  await ask(keptFetch, server.url)
  // Not yet seen by the client when it asks.
  server.sockets[0].resetAndDestroy()
  assert.equal((await ask(keptFetch, server.url)).status, 304)
  await server.close()
  const restarted = await origin(t, server.port)

  assert.equal((await ask(keptFetch, restarted.url)).status, 304)
})

test('after a sleep longer than the connection is kept for, a new one is opened', async (t) => {
  const server = await origin(t)
  const keptFetch = mexericaKeptFetch()

  await ask(keptFetch, server.url)
  server.hang.add(server.sockets[0])
  const wake = Date.now() + 80_000

  t.mock.method(Date, 'now', () => wake)
  const started = performance.now()

  assert.equal((await ask(keptFetch, server.url)).status, 304)
  assert.ok(performance.now() - started < 400)
  assert.equal(server.connections, 2)
})

test('an unreachable server still fails within the time the caller gave', async (t) => {
  const silent = net.createServer(() => {})

  await new Promise((resolve) => silent.listen(0, '127.0.0.1', resolve))
  t.after(() => silent.close())
  const started = performance.now()

  await assert.rejects(
    ask(mexericaKeptFetch(), `http://127.0.0.1:${String(silent.address().port)}/`, 300),
    { name: 'TimeoutError' },
  )
  assert.ok(performance.now() - started < 1_000)
})
