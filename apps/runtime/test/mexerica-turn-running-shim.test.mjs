import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { runShim } from '../image/acp-shim.mjs'
import { TURN_FILE } from '../image/mexerica/turn-running.mjs'

// It answers a prompt only when told to, and is slow to answer a Stop.
const AGENT = `
const say = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
let prompt
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.method === 'session/cancel') return setTimeout(() => say(prompt, { stopReason: 'cancelled' }), 300)
  if (m.method !== 'session/prompt') return say(m.id, { sessionId: 's1', configOptions: [] })
  prompt = m.id
  if (m.params.prompt[0].text === 'short') setTimeout(() => say(m.id, { stopReason: 'end_turn' }), 100)
})
`

test('the conversation is marked while an answer runs, until it ends or the person stops it', async () => {
  const home = mkdtempSync(join(tmpdir(), 'mexerica-turn-shim-'))
  const [input, output] = [new PassThrough(), new PassThrough()]
  const replies = new Map()
  let child
  let id = 0

  createInterface({ input: output }).on('line', (line) => {
    const message = JSON.parse(line)
    replies.get(message.id)?.(message)
  })
  runShim({
    provider: 'grok',
    input,
    output,
    runtimeEnv: { HOME: home, PATH: process.env.PATH },
    spawnAgent: (_, env) =>
      (child = spawn(process.execPath, ['-e', AGENT], { env, stdio: ['pipe', 'pipe', 'inherit'] })),
    onExit: () => {},
    log: () => {},
  })
  const send = (method, params, request = true) =>
    new Promise((resolve) => {
      const message = { jsonrpc: '2.0', method, params, ...(request ? { id: ++id } : {}) }
      if (request) replies.set(id, resolve)
      else resolve()
      input.write(`${JSON.stringify(message)}\n`)
    })
  const prompt = (text) =>
    send('session/prompt', { sessionId: 's1', prompt: [{ type: 'text', text }] })
  const until = async (wanted) => {
    const [name] = readdirSync(join(home, '.mexerica', 'session-homes')).filter(
      (n) => !n.startsWith('.'),
    )
    const file = join(home, '.mexerica', 'session-homes', name, TURN_FILE)
    for (let tries = 0; existsSync(file) !== wanted; tries++) {
      assert.ok(tries < 40, `the mark should be ${wanted ? 'there' : 'gone'}`)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  try {
    await send('initialize', { protocolVersion: 1 })
    await send('session/new', {
      cwd: home,
      mcpServers: [],
      _meta: { 'ai.nuphos/session': { env: { NUPHOS_SESSION_ID: 'c1' } } },
    })
    await until(false)
    const short = prompt('short')
    await until(true)
    await short
    await until(false)
    const long = prompt('long')
    await until(true)
    await send('session/cancel', { sessionId: 's1' }, false)
    // Before the agent has answered the Stop, which takes it 300 ms.
    await until(false)
    assert.equal((await long).result.stopReason, 'cancelled')
  } finally {
    child?.kill()
    rmSync(home, { recursive: true, force: true })
  }
})
