import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  listConnections,
  piAgentRoot,
  piRoute,
  removeConnection,
  renameConnection,
  saveConnection,
} from '../image/mexerica/pi-connections.mjs'
import knownModels, { learnedProviders } from '../image/mexerica/pi-known-models.mjs'
import { runPiLogin } from '../image/pi-login.mjs'
import { piAgentDir, piTurnError } from '../image/pi-session.mjs'

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

function agent(t) {
  const home = mkdtempSync(join(tmpdir(), 'pi-connections-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dir = piAgentRoot(home)
  mkdirSync(dir, { recursive: true })
  return { home, dir }
}

const work = (key, name = 'Work') => ({
  name,
  protocol: 'openai-chat',
  baseUrl: 'https://ai.example/v1',
  models: ['m1', 'm2'],
  key,
})

test('two connections to one service keep a key each, beside the login Pi already had', (t) => {
  const { dir } = agent(t)
  const login = { deepseek: { type: 'api_key', key: 'sk-before' } }
  const mine = { providers: { custom: { baseUrl: 'http://localhost:1/v1' } } }
  writeFileSync(join(dir, 'auth.json'), JSON.stringify(login))
  writeFileSync(join(dir, 'models.json'), JSON.stringify(mine))

  const first = saveConnection(dir, work('first-key'))
  const second = saveConnection(dir, work('second-key', 'Home'))
  assert.notEqual(first, second)
  const auth = readJson(join(dir, 'auth.json'))
  assert.equal(auth[first].key, 'first-key')
  assert.equal(auth[second].key, 'second-key')
  assert.deepEqual(auth.deepseek, login.deepseek)
  assert.deepEqual(readJson(join(dir, 'models.json')).providers.custom, mine.providers.custom)
  // The first one connected stays the one conversations start on.
  assert.equal(readJson(join(dir, 'settings.json')).defaultProvider, first)

  saveConnection(dir, { id: second, key: 'second-new', models: ['m3'] })
  renameConnection(dir, second, 'Office')
  assert.equal(readJson(join(dir, 'auth.json'))[first].key, 'first-key')
  assert.equal(readJson(join(dir, 'auth.json'))[second].key, 'second-new')
  const listed = listConnections(dir)
  assert.deepEqual(
    listed.map(({ name, models, ready }) => ({ name, models, ready })),
    [
      { name: 'Work', models: ['m1', 'm2'], ready: true },
      { name: 'Office', models: ['m3'], ready: true },
    ],
  )
  assert.doesNotMatch(JSON.stringify(listed), /first-key|second-/u)
})

test('a removed connection takes its key out of every conversation, and only its own', (t) => {
  const { home, dir } = agent(t)
  const first = saveConnection(dir, work('first-key'))
  const second = saveConnection(dir, work('second-key'))
  const homes = join(home, '.mexerica', 'session-homes')
  const conversation = piAgentDir(home, join(homes, 'conversation-a'), home)
  assert.equal(readJson(join(conversation, 'auth.json'))[first].key, 'first-key')

  removeConnection(dir, first, homes)
  for (const at of [dir, conversation]) {
    assert.deepEqual(Object.keys(readJson(join(at, 'auth.json'))), [second])
    assert.deepEqual(Object.keys(readJson(join(at, 'models.json')).providers), [second])
  }
  assert.equal(readJson(join(dir, 'settings.json')).defaultProvider, second)
  removeConnection(dir, second, homes)
  // An empty login file would read as signed in.
  assert.equal(existsSync(join(dir, 'auth.json')), false)
  assert.throws(() => removeConnection(dir, 'deepseek', homes), /Unknown connection/u)
})

test('a key reaches Pi as it is, never as a variable or a command', (t) => {
  const { dir } = agent(t)
  const id = saveConnection(dir, work('!run$HOME'))
  assert.equal(readJson(join(dir, 'auth.json'))[id].key, '$!run$$HOME')
})

test('settings that cannot be read are left as they are, and the error does not quote them', (t) => {
  const { dir } = agent(t)
  writeFileSync(join(dir, 'auth.json'), '{"deepseek": secret-text')
  assert.throws(
    () => saveConnection(dir, work('new-key-0')),
    (error) => /could not be read/u.test(error.message) && !error.message.includes('secret-text'),
  )
  assert.equal(readFileSync(join(dir, 'auth.json'), 'utf8'), '{"deepseek": secret-text')
  assert.equal(existsSync(join(dir, 'models.json')), false)
})

test('each format reaches the address Pi’s own client expects', () => {
  assert.deepEqual(piRoute('anthropic-messages', 'https://api.anthropic.com/v1/'), {
    api: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
  })
  assert.equal(piRoute('openai-chat', 'https://api.openai.com/v1').api, 'openai-responses')
  assert.deepEqual(
    piRoute('openai-chat', 'https://generativelanguage.googleapis.com/v1beta/openai'),
    {
      api: 'google-generative-ai',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    },
  )
  assert.equal(piRoute('openai-chat', 'http://localhost:11434/v1').compat.supportsStore, false)
  for (const address of [
    'http://ai.example/v1',
    'https://u:p@ai.example',
    'https://ai.example?k=1',
  ])
    assert.throws(() => piRoute('openai-chat', address), /Not an address/u)
})

test('OpenAI’s models that hold no conversation are not offered', (t) => {
  const { dir } = agent(t)
  saveConnection(dir, {
    ...work('openai-key'),
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-6-sol', 'text-embedding-3-small', 'whisper-1', 'gpt-6-luna'],
  })
  assert.deepEqual(listConnections(dir)[0].models, ['gpt-6-sol', 'gpt-6-luna'])
})

async function service(t, key, header, rows) {
  const server = createServer((req, res) => {
    const ok = req.headers[header] === (header === 'authorization' ? `Bearer ${key}` : key)
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' })
    res.end(JSON.stringify(ok ? rows : { error: { message: `refused ${req.headers[header]}` } }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return `http://127.0.0.1:${server.address().port}`
}

async function signIn(home, answers, status = 'ready') {
  const frames = []
  await runPiLogin({
    lines: (async function* () {
      yield* answers
    })(),
    emit: (frame) => frames.push(frame),
    home,
    run: async () => JSON.stringify({ status }),
  })
  return frames
}

test('the sign-in connects three formats, each with its own models and key', async (t) => {
  const { home, dir } = agent(t)
  const openai = await service(t, 'openai-key', 'authorization', { data: [{ id: 'o1' }] })
  const anthropic = await service(t, 'anthropic-key', 'x-api-key', { data: [{ id: 'a1' }] })
  const gemini = await service(t, 'gemini-key', 'x-goog-api-key', {
    models: [
      { name: 'models/g1', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/embed', supportedGenerationMethods: ['embedContent'] },
    ],
  })
  const frames = await signIn(home, [
    'mexerica-new:openai-chat',
    `${openai}/v1`,
    'wrong-key',
    'openai-key',
    'o1',
  ])
  await signIn(home, ['mexerica-new:anthropic-messages', `${anthropic}/v1`, 'anthropic-key', 'a1'])
  await signIn(home, ['mexerica-new:google', `${gemini}/v1beta`, 'gemini-key', 'g1'])

  assert.equal(frames.at(-1).type, 'authenticated')
  assert.match(frames[3].message, /refused this key/u)
  assert.doesNotMatch(JSON.stringify(frames), /wrong-key|openai-key/u)
  assert.deepEqual(
    listConnections(dir).map(({ models }) => models),
    [['o1'], ['a1'], ['g1']],
  )
  assert.deepEqual(
    Object.values(readJson(join(dir, 'auth.json'))).map(({ key }) => key),
    ['openai-key', 'anthropic-key', 'gemini-key'],
  )
})

test('a second account is offered once the first is there, and one Pi refuses is not kept', async (t) => {
  const { home, dir } = agent(t)
  const options = async () => {
    const frames = []
    await runPiLogin({
      lines: (async function* () {})(),
      emit: (frame) => frames.push(frame),
      home,
    }).catch(() => {})
    return frames[0].options.map(({ value }) => value)
  }
  assert.ok(!(await options()).includes('mexerica-again:openai'))
  writeFileSync(join(dir, 'auth.json'), '{"openai":{"type":"api_key","key":"sk-one"}}')
  assert.ok((await options()).includes('mexerica-again:openai'))

  const address = await service(t, 'local-key', 'authorization', { data: [{ id: 'o1' }] })
  await assert.rejects(
    signIn(home, ['mexerica-new:openai-chat', address, 'local-key', 'o1'], 'missing'),
  )
  assert.deepEqual(listConnections(dir), [])
  assert.deepEqual(Object.keys(readJson(join(dir, 'auth.json'))), ['openai'])
})

test('an error that repeats a saved key of any shape is shown without it', (t) => {
  const { dir } = agent(t)
  saveConnection(dir, work('house$key-0001'))
  const sessions = join(dir, 'sessions', 'folder')
  mkdirSync(sessions, { recursive: true })
  writeFileSync(
    join(sessions, 'x_s1.jsonl'),
    JSON.stringify({
      type: 'message',
      message: { role: 'assistant', stopReason: 'error', errorMessage: 'bad house$key-0001 here' },
    }),
  )
  assert.equal(piTurnError(dir, 's1'), 'bad [redacted] here')
})

test('a key connection learns what Pi knows of the same model at the same address', () => {
  const openai = { provider: 'openai', baseUrl: 'https://api.openai.com/v1', cost: { input: 1 } }
  const known = { ...openai, id: 'big', input: ['text', 'image'], contextWindow: 400_000 }
  const mine = (provider, baseUrl, id) => ({
    provider,
    baseUrl,
    id,
    name: `${id} · Mine`,
    input: ['text'],
    contextWindow: 128_000,
    compat: { supportsStore: false },
  })
  const learned = new Map(
    learnedProviders([
      known,
      mine('key-a', openai.baseUrl, 'big'),
      mine('key-a', openai.baseUrl, 'unknown'),
      mine('key-b', 'https://ai.example.com/v1', 'big'),
    ]),
  )

  assert.deepEqual([...learned.keys()], ['key-a'])
  const [big, unknown] = learned.get('key-a').models
  assert.deepEqual(
    [big.name, big.input, big.contextWindow, big.provider],
    ['big · Mine', ['text', 'image'], 400_000, 'key-a'],
  )
  assert.deepEqual(big.compat, { supportsStore: false })
  assert.deepEqual(unknown, mine('key-a', openai.baseUrl, 'unknown'))
})

test('a conversation opens with a thinking level its learned model takes', () => {
  const model = (provider, more) => ({
    provider,
    id: 'always',
    baseUrl: 'https://ai.example/v1',
    api: 'a',
    ...more,
  })
  const done = []
  let open
  knownModels({
    on: (_name, run) => (open = run),
    registerProvider: (id) => done.push(id),
    getThinkingLevel: () => 'off',
    setThinkingLevel: (level) => done.push(level),
  })
  open({}, { modelRegistry: { getAll: () => [model('pi', { reasoning: true }), model('key-a')] } })
  assert.deepEqual(done, ['key-a', 'off'])
})

test('what Desktop builds into the app imports nothing but Node and its own files', () => {
  const image = new URL('../image/mexerica/pi-connections.mjs', import.meta.url)
  const pending = [image.href]
  const seen = new Set()
  while (pending.length) {
    const file = pending.pop()
    if (seen.has(file)) continue
    seen.add(file)
    const source = readFileSync(new URL(file), 'utf8')
    for (const [, still, lazy] of source.matchAll(/\bfrom\s+'([^']+)'|\bimport\('([^']+)'\)/gu)) {
      const name = still ?? lazy
      if (name.startsWith('node:')) continue
      assert.match(name, /^\.{1,2}\//u, `${file} imports ${name}`)
      pending.push(new URL(name, file).href)
    }
  }
  assert.ok(seen.size > 1)
})
