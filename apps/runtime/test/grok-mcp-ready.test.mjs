import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { test } from 'node:test'

import { runShim } from '../image/acp-shim.mjs'

// Grok stand-in: answers session/new at once and reports its MCP servers connected
// MCP_DELAY ms later (never, when it is unset); a prompt answers with how long after
// the session opened it arrived.
const FAKE_GROK = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
let opened = 0
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/new') {
    opened = Date.now()
    out({ id: m.id, result: { sessionId: 's1', configOptions: [] } })
    if (process.env.MCP_DELAY)
      setTimeout(() => out({ method: '_x.ai/mcp_initialized', params: { sessionId: 's1' } }), Number(process.env.MCP_DELAY))
    return
  }
  out({ id: m.id, result: m.method === 'session/prompt' ? { stopReason: 'end_turn', after: Date.now() - opened } : {} })
})
`

async function withGrok(mcpDelay, run, options = {}) {
  const home = await mkdtemp(join(tmpdir(), 'nuphos-grok-mcp-test-'))
  const input = new PassThrough()
  const output = new PassThrough()
  const children = []
  const replies = new Map()
  createInterface({ input: output }).on('line', (line) => {
    const message = JSON.parse(line)
    replies.get(message.id)?.(message)
  })
  runShim({
    provider: 'grok',
    input,
    output,
    runtimeEnv: { HOME: home, PATH: process.env.PATH },
    spawnAgent: (command, env) => {
      const child = spawn(process.execPath, ['-e', FAKE_GROK], {
        env: { ...env, MCP_DELAY: mcpDelay ?? '' },
        stdio: ['pipe', 'pipe', 'inherit'],
      })
      children.push(child)
      return child
    },
    onExit: () => {},
    settleMs: 20,
    log: () => {},
    ...options,
  })
  let id = 0
  const call = (method, params) =>
    new Promise((resolve) => {
      replies.set(++id, resolve)
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })
  const notify = (method, params) =>
    input.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`)
  try {
    await call('initialize', { protocolVersion: 1 })
    await run({ call, notify })
  } finally {
    for (const child of children) child.kill()
    await rm(home, { recursive: true, force: true })
  }
}

const servers = [{ type: 'http', name: 'tools', url: 'http://127.0.0.1:9/mcp', headers: [] }]
const prompt = { sessionId: 's1', prompt: [{ type: 'text', text: 'hi' }] }

test('the first Grok prompt waits until its MCP servers are connected', async () => {
  await withGrok('300', async ({ call }) => {
    await call('session/new', { cwd: '/workspace', mcpServers: servers })
    const [first, second] = await Promise.all([
      call('session/prompt', prompt),
      call('session/prompt', prompt),
    ])
    assert(
      first.result.after >= 300,
      `prompt reached Grok ${first.result.after} ms after session/new`,
    )
    assert(second.result.after >= first.result.after)
    const later = await call('session/prompt', prompt)
    assert.equal(later.result.stopReason, 'end_turn')
  })
})

test('a session without MCP servers prompts at once', async () => {
  await withGrok(undefined, async ({ call }) => {
    await call('session/new', { cwd: '/workspace', mcpServers: [] })
    const reply = await call('session/prompt', prompt)
    assert(reply.result.after < 300)
  })
})

test('the wait for MCP servers that never connect is bounded', async () => {
  await withGrok(
    undefined,
    async ({ call }) => {
      await call('session/new', { cwd: '/workspace', mcpServers: servers })
      const reply = await call('session/prompt', prompt)
      assert(
        reply.result.after >= 200 && reply.result.after < 2000,
        `after ${reply.result.after} ms`,
      )
    },
    { mcpReadyMs: 200 },
  )
})

test('a stop while the first prompt waits for MCP servers cancels it', async () => {
  await withGrok('500', async ({ call, notify }) => {
    await call('session/new', { cwd: '/workspace', mcpServers: servers })
    const waiting = call('session/prompt', prompt)
    notify('session/cancel', { sessionId: 's1' })
    assert.deepEqual((await waiting).result, { stopReason: 'cancelled' })
  })
})
