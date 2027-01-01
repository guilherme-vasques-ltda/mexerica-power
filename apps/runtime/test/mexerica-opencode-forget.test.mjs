// Mexerica: a prompt OpenCode 2.x refused for a limit does not pile up in its history.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { runShim } from '../image/acp-shim.mjs'

// OpenCode 2.x as its history sees it: the prompt is stored before the model is asked. The text
// says how the turn ends: `fail <status>`, after a tool call for `use a tool`, or an answer.
const AGENT = `
const fs = require('node:fs')
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'session/new') return say({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'ses_1', configOptions: [] } })
  if (m.method !== 'session/prompt') return say({ jsonrpc: '2.0', id: m.id, result: {} })
  const text = m.params.prompt.at(-1).text
  const history = JSON.parse(fs.readFileSync(process.env.HISTORY))
  const add = (type, rest) => history.push({ id: 'msg_' + history.length, type, time: { created: Date.now() }, ...rest })
  add('user', { text })
  const status = Number(/fail (\\d+)/.exec(text)?.[1])
  add('assistant', { content: text.includes('use a tool') ? [{ type: 'tool' }] : status ? [] : [{ type: 'text' }] })
  fs.writeFileSync(process.env.HISTORY, JSON.stringify(history))
  // Not in the millisecond the next prompt is sent in.
  setTimeout(() => say(status
    ? { jsonrpc: '2.0', id: m.id, error: { code: -32003, message: 'limit', data: { errorName: 'provider.quota', status } } }
    : { jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } }), 5)
})
`

// The `api` command: lists newest first, and a committed revert drops a message and what followed.
const cli = (history) => `#!${process.execPath}
const fs = require('node:fs')
const [, , command, , method, path, , body] = process.argv
const file = ${JSON.stringify(history)}
const staged = file + '.staged'
const messages = JSON.parse(fs.readFileSync(file))
if (command !== 'api') process.exit(1)
if (method === 'GET') process.stdout.write(JSON.stringify({ data: messages.reverse() }))
else if (path.endsWith('/revert/stage')) fs.writeFileSync(staged, JSON.parse(body).messageID)
else {
  const from = messages.findIndex(({ id }) => id === fs.readFileSync(staged, 'utf8'))
  fs.writeFileSync(file, JSON.stringify(messages.slice(0, from)))
}
`

/** Sends each prompt in turn and returns the prompts left in OpenCode's history. */
async function historyAfter(prompts) {
  const home = mkdtempSync(join(tmpdir(), 'mexerica-opencode-forget-'))
  const history = join(home, 'history.json')
  const executable = join(home, 'opencode')
  writeFileSync(history, '[]')
  writeFileSync(executable, cli(history), { mode: 0o755 })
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
    runtimeEnv: { HOME: home, PATH: process.env.PATH, NUPHOS_AGENT_EXECUTABLE: executable },
    acceptsPure: async () => false,
    spawnAgent: (_, env) =>
      (child = spawn(process.execPath, ['-e', AGENT], {
        env: { ...env, HISTORY: history },
        stdio: ['pipe', 'pipe', 'inherit'],
      })),
    onExit: () => {},
    log: () => {},
  })
  const send = (method, params) =>
    new Promise((resolve) => {
      replies.set(++id, resolve)
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })

  try {
    await send('initialize', { protocolVersion: 1 })
    await send('session/new', { cwd: home, mcpServers: [] })
    for (const text of prompts)
      await send('session/prompt', { sessionId: 'ses_1', prompt: [{ type: 'text', text }] })

    return JSON.parse(readFileSync(history))
      .filter(({ type }) => type === 'user')
      .map(({ text }) => text)
  } finally {
    child?.kill()
    rmSync(home, { recursive: true, force: true })
  }
}

// The stand-in CLI is a script with a shebang.
const skip = process.platform === 'win32'

test('a prompt OpenCode 2.x keeps refusing stays once in its history', { skip }, async () => {
  for (const status of [402, 429]) {
    const prompt = `fail ${status}`

    assert.deepEqual(await historyAfter(['answer', prompt, prompt, prompt]), ['answer', prompt])
  }
})

test('a refused prompt stays when the next one does not carry it', { skip }, async () => {
  assert.deepEqual(await historyAfter(['fail 402', 'another']), ['fail 402', 'another'])
})

test('a refused turn that ran a tool, or another failure, is kept', { skip }, async () => {
  for (const prompt of ['use a tool, fail 402', 'fail 500'])
    assert.deepEqual(await historyAfter([prompt, prompt]), [prompt, prompt])
})
