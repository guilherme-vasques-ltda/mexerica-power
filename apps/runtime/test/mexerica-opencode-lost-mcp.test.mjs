// Mexerica: an MCP server that answers, and then fails when OpenCode connects it, is never lost in silence.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { runShim } from '../image/acp-shim.mjs'
import { openCode2LostMcp } from '../image/mexerica/silent-mcp.mjs'

// An OpenCode that opens its session without `crm` and `shop`. 1.x connects `crm` once asked to;
// 2.x only writes in its log that it gave up on `shop`.
const AGENT = `
const connected = { notes: true }
const asked = []
if (process.env.FAKE_PORT)
  require('node:http').createServer((request, response) => {
    const path = request.url.split('?')[0]
    if (request.method === 'POST') {
      asked.push(path)
      if (path === '/mcp/crm/connect') connected.crm = true
    }
    const status = Object.fromEntries(['crm', 'notes', 'shop'].map((name) =>
      [name, { status: connected[name] ? 'connected' : 'failed' }]))
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(request.method === 'POST' ? true : status))
  }).listen(Number(process.env.FAKE_PORT), '127.0.0.1')
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/new' && !process.env.FAKE_PORT && process.env.OPENCODE_PRINT_LOGS === '1')
    process.stderr.write('timestamp=2027-01-01T21:51:08.111Z level=WARN message="mcp connect failed" server=shop status.status=failed\\n')
  const result = m.method === 'session/prompt'
    ? { stopReason: 'end_turn', prompt: m.params.prompt, asked }
    : { sessionId: 's1', configOptions: [] }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n')
})
`

/** What the Agent reads before the first message, and what OpenCode was asked to connect. */
async function firstPrompt(major) {
  const home = mkdtempSync(join(tmpdir(), 'mexerica-lost-mcp-'))
  const [input, output] = [new PassThrough(), new PassThrough()]
  const replies = new Map()
  let child
  let id = 0

  createInterface({ input: output }).on('line', (line) => {
    const message = JSON.parse(line)
    replies.get(message.id)?.(message)
  })
  runShim({
    provider: 'opencode',
    input,
    output,
    runtimeEnv: { HOME: home, PATH: process.env.PATH },
    acceptsPure: async () => major === 1,
    spawnAgent: (command, env) =>
      (child = spawn(process.execPath, ['-e', AGENT], {
        env: { ...env, FAKE_PORT: command.includes('--port') ? command.at(-1) : '' },
        stdio: 'pipe',
      })),
    onExit: () => {},
    log: () => {},
  })
  const call = (method, params) =>
    new Promise((resolve) => {
      replies.set(++id, resolve)
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })

  try {
    await call('initialize', { protocolVersion: 1 })
    const { result } = await call('session/new', {
      cwd: home,
      mcpServers: ['crm', 'notes', 'shop'].map((name) => ({
        name,
        command: 'node',
        args: [],
        env: [],
      })),
      _meta: { 'ai.nuphos/session': { env: { NUPHOS_SESSION_ID: 'c1' } } },
    })
    const reply = await call('session/prompt', {
      sessionId: result.sessionId,
      prompt: [{ type: 'text', text: 'hi' }],
    })

    return { told: reply.result.prompt.map(({ text }) => text).join('\n'), ...reply.result }
  } finally {
    child?.kill()
    rmSync(home, { recursive: true, force: true })
  }
}

test('OpenCode 1.x is asked once to connect what it lost, and the Agent is told what stays out', async () => {
  const { told, asked } = await firstPrompt(1)

  assert.deepEqual(asked.sort(), ['/mcp/crm/connect', '/mcp/shop/connect'])
  assert.match(told, /- shop was not added/u)
  assert.doesNotMatch(told, /(?:crm|notes) was not added/u)
})

test('the Agent is told what OpenCode 2.x gave up on', async () => {
  const { told } = await firstPrompt(2)

  assert.match(told, /- shop was not added/u)
  assert.doesNotMatch(told, /(?:crm|notes) was not added/u)
})

test('only the line that says OpenCode 2.x gave up names a server', () => {
  const line = (message, server) =>
    `timestamp=2027-01-01T21:51:08.111Z level=WARN message="${message}" server=${server} status.status=failed`

  assert.equal(openCode2LostMcp(line('mcp connect failed', 'crm')), 'crm')
  assert.equal(openCode2LostMcp(line('mcp connect failed', '"my \\"crm\\""')), 'my "crm"')
  assert.equal(openCode2LostMcp(line('retrying MCP connect', 'crm')), undefined)
})
