import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { test } from 'node:test'

import { runShim } from '../image/acp-shim.mjs'

// Grok stand-in: answers session/new, load and resume at once and reports the session's MCP
// servers connected MCP_DELAY ms later (before it answers, when 0; never, when it is unset). A prompt answers with how
// long after the session last opened it arrived and the texts of every prompt so far.
const FAKE_GROK = `
const rl = require('node:readline').createInterface({ input: process.stdin })
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
let opened = 0
const texts = []
rl.on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (['session/new', 'session/load', 'session/resume'].includes(m.method)) {
    opened = Date.now()
    const ready = { method: '_x.ai/mcp_initialized', params: { sessionId: 's1' } }
    if (process.env.MCP_DELAY === '0') out(ready)
    out({ id: m.id, result: { sessionId: 's1', configOptions: [] } })
    if (process.env.MCP_DELAY && process.env.MCP_DELAY !== '0')
      setTimeout(() => out({ method: '_x.ai/mcp_initialized', params: { sessionId: 's1' } }), Number(process.env.MCP_DELAY))
    return
  }
  if (m.method !== 'session/prompt') return out({ id: m.id, result: {} })
  texts.push(m.params.prompt[0].text)
  out({ id: m.id, result: { stopReason: 'end_turn', after: Date.now() - opened, texts: [...texts] } })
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

const say = (text) => ({ sessionId: 's1', prompt: [{ type: 'text', text }] })

test('the first Grok prompts wait until its MCP servers are connected, in order', async () => {
  await withGrok('300', async ({ call }) => {
    await call('session/new', { cwd: '/workspace', mcpServers: servers })
    const [first, second] = await Promise.all([
      call('session/prompt', say('one')),
      call('session/prompt', say('two')),
    ])
    // Released by Grok's notice, long before the 20 s fallback.
    assert(first.result.after >= 300 && first.result.after < 2000, `after ${first.result.after} ms`)
    assert.deepEqual(first.result.texts, ['one'])
    assert.deepEqual(second.result.texts, ['one', 'two'])
    const later = await call('session/prompt', say('three'))
    assert.deepEqual(later.result.texts, ['one', 'two', 'three'])
  })
})

test('a prompt waiting when its session is opened again is answered once the servers connect', async () => {
  await withGrok('300', async ({ call }) => {
    await call('session/new', { cwd: '/workspace', mcpServers: servers })
    const waiting = call('session/prompt', say('one'))
    // Opened again while the first connection is still under way: its notice is not this one's.
    await new Promise((resolve) => setTimeout(resolve, 125))
    await call('session/load', { sessionId: 's1', cwd: '/workspace', mcpServers: servers })
    const reply = await waiting
    assert(reply.result.after >= 300 && reply.result.after < 2000, `after ${reply.result.after} ms`)
    assert.deepEqual(reply.result.texts, ['one'])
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

test('a late notice for an opening that timed out does not release the next one early', async () => {
  await withGrok(
    '300',
    async ({ call }) => {
      await call('session/new', { cwd: '/workspace', mcpServers: servers })
      await call('session/prompt', say('one'))
      await call('session/load', { sessionId: 's1', cwd: '/workspace', mcpServers: servers })
      const reply = await call('session/prompt', say('two'))
      assert(reply.result.after >= 190, `after ${reply.result.after} ms`)
    },
    { mcpReadyMs: 200 },
  )
})

test('notices that arrive before the session is answered leave nothing to wait for', async () => {
  await withGrok(
    '0',
    async ({ call }) => {
      await call('session/new', { cwd: '/workspace', mcpServers: servers })
      await call('session/load', { sessionId: 's1', cwd: '/workspace', mcpServers: servers })
      const reply = await call('session/prompt', say('one'))
      assert(reply.result.after < 150, `after ${reply.result.after} ms`)
    },
    { mcpReadyMs: 350 },
  )
})
