import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { check, destinations, flags, journey } from './destinations.mjs'
import { permits, project } from './free.mjs'
import { localTurn } from './local.mjs'
import { classify } from './agent.mjs'
import { transport } from './transport.mjs'
import { setToolsServer, toolExchange } from '../fixture-mcp.mjs'

test('the original ordering and all planned disruptions are preserved', () => {
  const rows = Array.from({ length: 42 }, (_, i) => journey(i + 1, 4000))
  assert.deepEqual(rows.reduce((counts, { kind }) => ({ ...counts, [kind]: (counts[kind] || 0) + 1 }), {}), { chain: 21, form: 11, delivery: 10 })
  assert.deepEqual(rows.slice(0, 4).map((row) => row.kind), ['chain', 'form', 'chain', 'delivery'])
  assert.deepEqual(flags, { 2: 'disconnect', 18: 'browser', 28: 'engine' })
  assert.equal(new Set(rows.map((row) => row.batch)).size, 42)
})

test('the transport cuts only the selected device after a successful upgrade', { timeout: 5000 }, async () => {
  const upstream = createServer()
  const sockets = new Set()
  upstream.on('upgrade', (req, socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    if (req.url.endsWith('?rejected')) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const fixture = await transport(`http://127.0.0.1:${upstream.address().port}`)
  const clients = new Set()
  const open = async (device, rejected = false) => {
    const socket = connect(+new URL(fixture.url).port, '127.0.0.1')
    clients.add(socket)
    await once(socket, 'connect')
    socket.write(`GET /agent/devices/${device}/runtime-tunnel${rejected ? '?rejected' : ''} HTTP/1.1\r\nHost: fixture\r\nConnection: upgrade\r\nUpgrade: websocket\r\n\r\n`)
    await once(socket, 'data')

    return socket
  }
  try {
    fixture.selectDevice('selected')
    const other = await open('other')
    await open('selected', true)
    const selected = await open('selected')
    assert.deepEqual(fixture.state(), { opened: 1, active: 1, cut: false, rejoinedMs: null })
    const closed = once(selected, 'close')

    assert.equal(fixture.cut(), true)
    await closed
    assert.equal(other.destroyed, false)
    assert.equal(fixture.state().active, 0)
    await open('selected')
    assert.equal(fixture.state().opened, 2)
    assert.equal(fixture.state().active, 1)
    assert.equal(typeof fixture.state().rejoinedMs, 'number')
  } finally {
    fixture.close()
    for (const socket of [...sockets, ...clients]) socket.destroy()
    upstream.close()
  }
})

test('the destination keeps duplicates and judges exact fields independently', async () => {
  const fixture = await destinations()
  try {
    const row = journey(2, fixture.port)
    const url = new URL(row.urls[2])
    const fields = new URLSearchParams({ nome: row.name, email: row.email, cidade: row.city, obs: row.batch }).toString()
    const send = async () => {
      const req = request({ hostname: '127.0.0.1', port: fixture.port, path: url.pathname, method: 'POST', headers: { Host: url.host } })
      const response = once(req, 'response')
      req.end(fields)
      const [res] = await response
      res.resume()
      assert.equal(res.statusCode, 200)
    }
    await send()
    assert.deepEqual(check(row, fixture.ledger, { files: 0, named: 0 }, true).failures, [])
    await send()
    assert.equal(check(row, fixture.ledger, { files: 0, named: 0 }, true).duplicates, 1)
    assert.ok(check(row, fixture.ledger, { files: 0, named: 0 }, false).failures.includes('reply_missing'))
  } finally { fixture.close() }
})

test('no unrecognised text, images, routes, other tools, or unmarked sends reach or leave the free driver', () => {
  const row = journey(1, 4000)
  const receipts = new Set()
  const result = project({ status: 'done', screenshot: 'image-data', screen: {
    app: 'Safari', title: 'Chamado aberto', random: 'hidden',
    controls: [{ role: 'AXStaticText', label: 'Private source', text: 'other data CH-123456' }, { role: 'AXImage', label: 'image' }],
  } }, receipts)
  assert.deepEqual(result.screen.controls, [{ role: 'AXStaticText', label: '', text: 'CH-123456' }])
  assert.ok(!/Private|other data|hidden|image/.test(JSON.stringify(result)))
  const okay = (...steps) => permits({ steps }, row, receipts)
  assert.ok(okay({ action: 'open_url', url: row.urls[0] }))
  assert.ok(!okay({ action: 'open_url', url: row.urls[2] }))
  assert.ok(!okay({ action: 'click', label: 'Mandar', role: 'AXButton' }))
  assert.ok(!okay({ action: 'launch_shell' }))
  assert.ok(okay({ action: 'type', role: 'AXTextArea', text: 'CH-123456' }))
  assert.ok(!okay({ action: 'type', role: 'AXTextArea', text: 'CH-223456' }))
})

test('local inference transport forwards just allowed steps and projected screen text', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'replay-local-test-'))
  const row = journey(2, 4000)
  const proposed = [
    { done: false, steps: [{ action: 'open_url', url: row.urls[2] }] },
    { done: false, steps: [{ action: 'click', role: 'AXButton', label: 'Quero participar', ends: 'send', what: 'form' }] },
    { done: true, steps: [] },
  ]
  const input = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    input.push(JSON.parse(body))
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(proposed.shift()) } }] }))
  })
  const calls = []
  let result
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  writeFileSync(join(folder, 'replay-local-port'), String(server.address().port))
  try {
    assert.equal(await localTurn(row, async (steps) => {
      calls.push(steps)
      return {
        status: 'done', pixels: 'not-for-the-model',
        screen: { app: 'Safari', title: 'Inscrição na oficina', controls: [{ role: 'AXButton', label: 'Quero participar' }] },
      }
    }, folder, (event) => { result = event }), true)
    assert.equal(calls.length, 2)
    assert.equal(result.endReason, 'done')
    assert.equal(input.length, 3)
    assert.match(JSON.stringify(input[1].messages), /Quero participar/)
    assert.doesNotMatch(JSON.stringify(input), /not-for-the-model/)
  } finally {
    server.closeAllConnections()
    server.close()
    rmSync(folder, { recursive: true, force: true })
  }
})

test('MCP diagnostics retain only fixed categories and distinguish HTTP, JSON-RPC and tool failures', async () => {
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const { method, params } = JSON.parse(body)
    if (method === 'initialize') {
      res.setHeader('mcp-session-id', 'fixture')
      return res.end('{"result":{}}')
    }
    if (req.headers['mcp-session-id'] !== 'fixture') {
      res.statusCode = 400
      return res.end('missing session fixture')
    }
    if (method === 'tools/list') return res.end('{"result":{"tools":[{"name":"skyberga_steps"}]}}')
    if (params.name === 'http') {
      res.statusCode = 503
      return res.end('body not copied')
    }
    if (params.name === 'rpc') return res.end('{"error":{"code":-32601,"message":"Unknown tool"}}')
    res.end(`{"result":{"isError":true,"content":[{"type":"text","text":"${params.name}: detail not copied"}]}}`)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  setToolsServer('fixture', { url: `http://127.0.0.1:${server.address().port}`, headers: [] })
  const call = async (name) => classify(await toolExchange('fixture', 'tools/call', { name }))
  try {
    const catalog = await toolExchange('fixture', 'tools/list', {})
    assert.equal(catalog.message.result.tools.some(({ name }) => name === 'skyberga_steps'), true)
    const [http, rpc, invalid, comm] = await Promise.all(['http', 'rpc', 'invalid_command', 'comm_error'].map(call))
    assert.equal(http.http, 503)
    assert.equal(http.replyShape, 'not_json')
    assert.equal(http.httpError, true)
    assert.equal(rpc.jsonRpcError, true)
    assert.equal(rpc.httpError, false)
    assert.equal(invalid.reason, 'invalid_command')
    assert.equal(invalid.toolError, true)
    assert.equal(comm.reason, 'comm_error')
    assert.equal(comm.commStage, 'unknown')
    for (const [text, expected] of [
      ['comm_error: this call did not start any steps.', 'before_steps'],
      ['comm_error: the steps may have run. Never restart them.', 'after_start'],
    ]) {
      const result = { isError: true, content: [{ type: 'text', text }] }
      assert.equal(classify({ status: 200, message: { result } }).commStage, expected)
    }
    assert.doesNotMatch(JSON.stringify([http, rpc, invalid, comm]), /not copied/)
  } finally {
    setToolsServer('fixture', undefined)
    server.closeAllConnections()
    server.close()
  }
})
