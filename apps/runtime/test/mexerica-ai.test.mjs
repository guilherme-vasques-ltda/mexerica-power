import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { test } from 'node:test'

import { SESSION_META, runShim } from '../image/acp-shim.mjs'
import { mexericaAiModels, openCodeMexericaAi } from '../image/mexerica/mexerica-ai.mjs'

/** A backend stand-in: answers what it was asked, with the authorization it got. */
async function backend(t) {
  const seen = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    seen.push({
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      body: Buffer.concat(chunks).toString('utf8'),
    })
    if (req.url === '/mexerica-ai/v1/chat/completions') {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: {"choices":[]}\n\n')
      res.end('data: [DONE]\n\n')
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ object: 'list', data: [] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return { url: `http://127.0.0.1:${server.address().port}`, seen }
}

async function credentials(t, token) {
  const dir = await mkdtemp(join(tmpdir(), 'mexerica-ai-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  if (token) await writeFile(join(dir, 'MEXERICA_AI_TOKEN'), `${token}\n`)
  return dir
}

const provider = (env) => JSON.parse(env.OPENCODE_CONFIG_CONTENT ?? '{}').provider?.['mexerica-ai']

test('keeps only names the app could show, once each', () => {
  assert.deepEqual(mexericaAiModels(' mexerica-model, bad name ,mexerica-model,,x@1 '), [
    'mexerica-model',
    'x@1',
  ])
  assert.deepEqual(mexericaAiModels(undefined), [])
})

test('adds nothing unless the image asks, the backend offers a model and the session has its folder', async (t) => {
  const dir = await credentials(t, 'turn-1')
  const base = {
    MEXERICA_AI_RELAY: '1',
    MEXERICA_AI_MODELS: 'mexerica-model',
    NUPHOS_BACKEND_URL: 'https://api.example.test',
    OPENAB_CREDENTIALS_DIR: dir,
  }
  for (const env of [
    { ...base, MEXERICA_AI_RELAY: undefined },
    { ...base, MEXERICA_AI_MODELS: '' },
    { ...base, NUPHOS_BACKEND_URL: 'file:///etc' },
    { ...base, OPENAB_CREDENTIALS_DIR: undefined },
  ]) {
    const ours = await openCodeMexericaAi(env)
    assert.equal(ours.env, env)
    ours.close()
  }
})

test('a new Bot starts on the first route offered, and a model the session names stays', async (t) => {
  const dir = await credentials(t, 'turn-1')
  const base = {
    MEXERICA_AI_RELAY: '1',
    MEXERICA_AI_MODELS: 'mexerica-model,mexerica-fast',
    NUPHOS_BACKEND_URL: 'https://api.example.test',
    OPENAB_CREDENTIALS_DIR: dir,
  }
  const model = async (config) => {
    const ours = await openCodeMexericaAi({
      ...base,
      ...(config ? { OPENCODE_CONFIG_CONTENT: JSON.stringify(config) } : {}),
    })
    t.after(() => ours.close())
    return JSON.parse(ours.env.OPENCODE_CONFIG_CONTENT).model
  }

  assert.equal(await model(), 'mexerica-ai/mexerica-model')
  assert.equal(await model({ model: '' }), 'mexerica-ai/mexerica-model')
  assert.equal(await model({ model: 'chosen/by-the-person' }), 'chosen/by-the-person')
})

test('OpenCode gets a relay key, never the turn token, and each request carries the current token', async (t) => {
  const api = await backend(t)
  const dir = await credentials(t, 'turn-1')
  const ours = await openCodeMexericaAi({
    MEXERICA_AI_RELAY: '1',
    MEXERICA_AI_MODELS: 'mexerica-model',
    NUPHOS_BACKEND_URL: `${api.url}/`,
    OPENAB_CREDENTIALS_DIR: dir,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ agent: { title: { disable: true } } }),
  })
  t.after(() => ours.close())
  const config = JSON.parse(ours.env.OPENCODE_CONFIG_CONTENT)
  const entry = config.provider['mexerica-ai']

  assert.deepEqual(config.agent, { title: { disable: true } })
  assert.equal(entry.npm, '@ai-sdk/openai-compatible')
  assert.deepEqual(Object.keys(entry.models), ['mexerica-model'])
  assert.match(entry.options.baseURL, /^http:\/\/127\.0\.0\.1:\d+\/v1$/)
  assert.doesNotMatch(JSON.stringify(ours.env), /turn-1/)

  const ask = (key = entry.options.apiKey) =>
    fetch(`${entry.options.baseURL}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'mexerica-model', stream: true }),
    })

  const first = await ask()
  assert.equal(first.status, 200)
  assert.match(await first.text(), /data: \[DONE\]/)
  await writeFile(join(dir, 'MEXERICA_AI_TOKEN'), 'turn-2')
  assert.equal((await ask()).status, 200)
  const models = await fetch(`${entry.options.baseURL}/models`, {
    headers: { authorization: `Bearer ${entry.options.apiKey}` },
  })
  assert.equal(models.status, 200)
  assert.deepEqual(
    api.seen.map((s) => [s.method, s.url, s.authorization]),
    [
      ['POST', '/mexerica-ai/v1/chat/completions', 'Bearer turn-1'],
      ['POST', '/mexerica-ai/v1/chat/completions', 'Bearer turn-2'],
      ['GET', '/mexerica-ai/v1/models', 'Bearer turn-2'],
    ],
  )
  assert.equal(api.seen[0].body, '{"model":"mexerica-model","stream":true}')
})

test('the relay refuses another key, an unknown path and a session without a turn token', async (t) => {
  const api = await backend(t)
  const dir = await credentials(t)
  const ours = await openCodeMexericaAi({
    MEXERICA_AI_RELAY: '1',
    MEXERICA_AI_MODELS: 'mexerica-model',
    NUPHOS_BACKEND_URL: api.url,
    OPENAB_CREDENTIALS_DIR: dir,
  })
  t.after(() => ours.close())
  const { baseURL, apiKey } = provider(ours.env).options
  const get = (path, key) =>
    fetch(`${baseURL}${path}`, { headers: { authorization: `Bearer ${key}` } })

  assert.equal((await get('/models', 'other')).status, 401)
  assert.equal((await get('/other', apiKey)).status, 404)
  assert.equal((await get('/models', apiKey)).status, 401)
  assert.equal(api.seen.length, 0)
})

test('a request body cut mid-upload closes only that request', async (t) => {
  const api = await backend(t)
  const dir = await credentials(t, 'turn-1')
  const ours = await openCodeMexericaAi({
    MEXERICA_AI_RELAY: '1',
    MEXERICA_AI_MODELS: 'mexerica-model',
    NUPHOS_BACKEND_URL: api.url,
    OPENAB_CREDENTIALS_DIR: dir,
  })
  t.after(() => ours.close())
  const { baseURL, apiKey } = provider(ours.env).options
  const { hostname, port, pathname } = new URL(`${baseURL}/chat/completions`)
  const rejected = []
  const onRejection = (error) => rejected.push(error)
  process.on('unhandledRejection', onRejection)
  t.after(() => process.off('unhandledRejection', onRejection))

  const socket = connect(Number(port), hostname)
  await new Promise((resolve) => socket.once('connect', resolve))
  socket.write(
    `POST ${pathname} HTTP/1.1\r\nhost: ${hostname}\r\nauthorization: Bearer ${apiKey}\r\n` +
      'content-type: application/json\r\ncontent-length: 1000\r\n\r\n{"model":',
  )
  await new Promise((resolve) => setTimeout(resolve, 50))
  socket.destroy()
  await new Promise((resolve) => setTimeout(resolve, 100))

  assert.deepEqual(rejected, [])
  const models = await fetch(`${baseURL}/models`, {
    headers: { authorization: `Bearer ${apiKey}` },
  })
  assert.equal(models.status, 200)
  assert.equal(api.seen.filter((s) => s.method === 'POST').length, 0)
})

test('the OpenCode the shim starts in the image gets the provider from the session', async (t) => {
  const api = await backend(t)
  const dir = await credentials(t, 'turn-1')
  const home = await mkdtemp(join(tmpdir(), 'mexerica-ai-shim-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const input = new PassThrough()
  const output = new PassThrough()
  const children = []
  const replies = new Map()
  createInterface({ input: output }).on('line', (line) => {
    const message = JSON.parse(line)
    replies.get(message.id)?.(message)
  })
  const agent = `
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  const result = m.method === 'session/new'
    ? { sessionId: 's1', configOptions: [], config: process.env.OPENCODE_CONFIG_CONTENT }
    : {}
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n')
})`
  runShim({
    provider: 'opencode',
    input,
    output,
    runtimeEnv: {
      HOME: home,
      PATH: process.env.PATH,
      MEXERICA_AI_RELAY: '1',
      OPENAB_CREDENTIALS_DIR: dir,
    },
    spawnAgent: (_command, env) => {
      const child = spawn(process.execPath, ['-e', agent], {
        env,
        stdio: ['pipe', 'pipe', 'inherit'],
      })
      children.push(child)
      return child
    },
    onExit: () => undefined,
    settleMs: 20,
    log: () => undefined,
  })
  t.after(() => {
    for (const child of children) child.kill()
  })
  let id = 0
  const call = (method, params) =>
    new Promise((resolve) => {
      replies.set(++id, resolve)
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })

  await call('initialize', { protocolVersion: 1 })
  const created = await call('session/new', {
    cwd: home,
    mcpServers: [],
    _meta: {
      [SESSION_META]: {
        env: {
          NUPHOS_SESSION_ID: 'conversation-1',
          NUPHOS_BACKEND_URL: api.url,
          NUPHOS_TOKEN: 'conversation-token',
          MEXERICA_AI_MODELS: 'mexerica-model',
        },
      },
    },
  })
  const entry = provider({ OPENCODE_CONFIG_CONTENT: created.result.config })

  assert.deepEqual(Object.keys(entry.models), ['mexerica-model'])
  const res = await fetch(`${entry.options.baseURL}/models`, {
    headers: { authorization: `Bearer ${entry.options.apiKey}` },
  })
  assert.equal(res.status, 200)
  assert.equal(api.seen[0].authorization, 'Bearer turn-1')
})
