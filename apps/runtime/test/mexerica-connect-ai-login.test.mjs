import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  CONNECT_AI_CARDS,
  cardProvider,
  connectAiOptions,
  httpsAddress,
  proveKey,
} from '../image/mexerica/connect-ai-login.mjs'
import { runOpenCodeLogin, runOpenCodeLoginV2 } from '../image/opencode-login.mjs'

const KEY = 'sk-card-secret-1234'
const SERVER = { base: 'http://127.0.0.1:1', authorization: 'Basic x' }
const PROVIDERS = {
  all: [
    { id: 'zai', name: 'Z.AI' },
    { id: 'openrouter', name: 'OpenRouter' },
    { id: 'fireworks-ai', name: 'Fireworks AI' },
    { id: 'openai', name: 'OpenAI' },
  ],
  connected: ['openrouter'],
}

const json = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  body: { cancel: async () => {} },
})

/** Drives the 1.x sign-in, with a stand-in for OpenCode's server and for the AI's address. */
async function login(answers, { configFile, ai = () => json({ data: [] }) } = {}) {
  const frames = []
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const { origin, pathname } = new URL(url)
    calls.push({ url: String(url), method: init.method, headers: init.headers, body: init.body })
    if (origin !== SERVER.base) return ai(String(url), init)
    if (pathname === '/provider') return json(PROVIDERS)
    if (pathname === '/provider/auth') return json({})
    if (pathname.startsWith('/auth/')) return json(true)
    return json(null)
  }
  async function* lines() {
    yield* answers
  }
  let error
  await runOpenCodeLogin({
    server: SERVER,
    lines: lines(),
    emit: (frame) => frames.push(frame),
    fetchImpl,
    configFile: configFile ?? '/nonexistent/opencode.json',
  }).catch((cause) => (error = cause))
  return { frames, calls, error }
}

const saves = (calls) => calls.filter(({ url }) => url.startsWith(`${SERVER.base}/auth/`))
const withoutKey = (value) => assert.ok(!JSON.stringify(value).includes(KEY), 'the key leaked')

const otherProvider = (baseURL) =>
  cardProvider(
    CONNECT_AI_CARDS.find(({ id }) => id === 'other'),
    baseURL,
  )

async function tempConfig() {
  const dir = await mkdtemp(join(tmpdir(), 'connect-ai-'))
  return { dir, file: join(dir, 'opencode', 'opencode.json') }
}

test('the cards come first, only those OpenCode can take, with the connected one marked', () => {
  assert.deepEqual(connectAiOptions(PROVIDERS), [
    { value: 'mexerica-card:maritaca', label: 'Maritaca AI' },
    { value: 'mexerica-card:fireworks', label: 'Fireworks' },
    { value: 'mexerica-card:glm', label: 'GLM' },
    { value: 'mexerica-card:openrouter', label: 'OpenRouter', hint: 'Connected' },
    { value: 'mexerica-card:other', label: 'Other compatible AI' },
  ])
  assert.deepEqual(
    connectAiOptions({ ...PROVIDERS, config: false }).map(({ value }) => value),
    ['mexerica-card:fireworks', 'mexerica-card:glm', 'mexerica-card:openrouter'],
  )
})

test('the provider list keeps every OpenCode provider after the cards', async () => {
  const { frames } = await login(['free'])

  const values = frames[0].options.map(({ value }) => value)
  assert.deepEqual(values.slice(5), ['free', 'openai', 'openrouter', 'fireworks-ai', 'zai'])
})

test('a card OpenCode knows saves only the proved key, under that provider', async () => {
  const { frames, calls, error } = await login(['mexerica-card:glm', KEY])

  assert.equal(error, undefined)
  assert.deepEqual(frames.slice(1), [
    { type: 'input', message: 'GLM API key', secret: true },
    { type: 'authenticated' },
  ])
  const proof = calls.find(({ url }) => url.startsWith('https://api.z.ai/'))
  assert.equal(proof.url, 'https://api.z.ai/api/paas/v4/models')
  assert.equal(proof.headers.authorization, `Bearer ${KEY}`)
  assert.deepEqual(
    saves(calls).map(({ url, method, body }) => [url, method, JSON.parse(body)]),
    [[`${SERVER.base}/auth/zai`, 'PUT', { type: 'api', key: KEY }]],
  )
  withoutKey(frames)
})

test('OpenRouter proves the key on /key, since its models answer anyone', async () => {
  const { calls } = await login(['mexerica-card:openrouter', KEY])

  assert.ok(calls.some(({ url }) => url === 'https://openrouter.ai/api/v1/key'))
  assert.equal(saves(calls)[0].url, `${SERVER.base}/auth/openrouter`)
})

test('a refused key is never saved: it is asked again, and the sign-in ends after three', async () => {
  const refused = () => json({ error: 'invalid' }, 401)
  const { frames, calls, error } = await login(
    ['mexerica-card:fireworks', 'bad-1', 'bad-2', 'bad-3'],
    { ai: refused },
  )

  assert.ok(error)
  assert.equal(saves(calls).length, 0)
  assert.deepEqual(
    frames.filter(({ type }) => type === 'input').map(({ message }) => message),
    [
      'Fireworks API key',
      'Fireworks refused this key. Paste the API key again.',
      'Fireworks refused this key. Paste the API key again.',
    ],
  )
  assert.ok(!JSON.stringify(frames).includes('bad-'))
  assert.ok(!String(error.message).includes('bad-'))
})

test('a key the address could not judge is saved: no answer is not a refusal', async () => {
  const { calls, error } = await login(['mexerica-card:fireworks', KEY], {
    ai: async () => {
      throw new TypeError('fetch failed')
    },
  })

  assert.equal(error, undefined)
  assert.equal(saves(calls)[0].url, `${SERVER.base}/auth/fireworks-ai`)
})

test('Maritaca is written in the config with its address and models, never its key', async () => {
  const { dir, file } = await tempConfig()
  try {
    const { frames, calls, error } = await login(['mexerica-card:maritaca', KEY], {
      configFile: file,
      ai: () => json({ data: [{ id: 'S5' }, { id: 'S5-br-sp' }, { id: 'old' }] }),
    })

    assert.equal(error, undefined)
    const text = await readFile(file, 'utf8')
    assert.ok(!text.includes(KEY))
    assert.deepEqual(JSON.parse(text).provider['mexerica-maritaca'], {
      npm: '@ai-sdk/openai-compatible',
      name: 'Maritaca AI',
      options: { baseURL: 'https://chat.maritaca.ai/api' },
      models: { S5: { name: 'S5' }, 'S5-br-sp': { name: 'S5-br-sp' } },
    })
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    assert.deepEqual(JSON.parse(saves(calls)[0].body), { type: 'api', key: KEY })
    assert.equal(saves(calls)[0].url, `${SERVER.base}/auth/mexerica-maritaca`)
    withoutKey(frames)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('another AI takes its address and a listed model, and keeps the rest of the config', async () => {
  const { dir, file } = await tempConfig()
  try {
    await mkdir(join(dir, 'opencode'))
    await writeFile(file, JSON.stringify({ model: 'openai/gpt', provider: { x: { name: 'X' } } }))
    const { frames, calls, error } = await login(
      ['mexerica-card:other', 'https://ai.example.com/v1/', KEY, 'm-2'],
      { configFile: file, ai: () => json({ data: [{ id: 'm-1' }, { id: 'm-2' }] }) },
    )

    assert.equal(error, undefined)
    assert.deepEqual(frames[1], {
      type: 'input',
      message: 'API address',
      placeholder: 'https://api.example.com/v1',
    })
    assert.ok(calls.some(({ url }) => url === 'https://ai.example.com/v1/models'))
    const config = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(config.model, 'openai/gpt')
    assert.deepEqual(config.provider.x, { name: 'X' })
    assert.deepEqual(config.provider[otherProvider('https://ai.example.com/v1')].options, {
      baseURL: 'https://ai.example.com/v1',
    })
    assert.deepEqual(
      Object.keys(config.provider[otherProvider('https://ai.example.com/v1')].models),
      ['m-2'],
    )
    assert.ok(!JSON.stringify(config).includes(KEY))
    withoutKey(frames)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('another AI that lists no models has its model typed', async () => {
  const { dir, file } = await tempConfig()
  try {
    const { frames, error } = await login(
      ['mexerica-card:other', 'https://ai.example.com/v1', KEY, 'typed-model'],
      { configFile: file, ai: () => json({}, 404) },
    )

    assert.equal(error, undefined)
    assert.deepEqual(frames.at(-2), { type: 'input', message: 'Model name' })
    const config = JSON.parse(await readFile(file, 'utf8'))
    assert.deepEqual(
      Object.keys(config.provider[otherProvider('https://ai.example.com/v1')].models),
      ['typed-model'],
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('only an https address is taken, without credentials in it', async () => {
  assert.equal(httpsAddress(' https://a.example/v1// '), 'https://a.example/v1')
  for (const text of [
    'http://a.example/v1',
    'https://u:p@a.example',
    'https://a.example/v1?key=x',
    'https://a.example/v1#x',
    'not a url',
    'file:///etc',
  ])
    assert.equal(httpsAddress(text), undefined, text)
  const { calls, error } = await login(['mexerica-card:other', 'http://a.example', KEY])
  assert.ok(error)
  assert.equal(saves(calls).length, 0)
})

test('the key proof follows no redirect and reads only a model list', async () => {
  const seen = []
  const result = await proveKey('https://a.example/v1', '/models', KEY, async (url, init) => {
    seen.push(init.redirect)
    return json({ data: [{ id: 'a' }, { id: 7 }, {}] })
  })
  assert.deepEqual(result, { models: ['a'] })
  assert.deepEqual(seen, ['manual'])
  assert.deepEqual(await proveKey('https://a.example', '/models', KEY, async () => json({}, 403)), {
    refused: true,
  })
  assert.deepEqual(
    await proveKey('https://a.example', '/key', KEY, async () => json({ data: {} })),
    {},
  )
})

test('OpenCode 2.x connects a card it knows through its own store', async () => {
  const frames = []
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const { origin, pathname } = new URL(url)
    calls.push({ url: String(url), method: init.method, body: init.body })
    if (origin !== SERVER.base) return json({ data: [] })
    if (pathname === '/api/integration')
      return json({
        data: [
          { id: 'zai', name: 'Z.AI', methods: [{ type: 'key' }] },
          { id: 'openai', name: 'OpenAI', methods: [{ type: 'key' }] },
        ],
      })
    return { ok: true, status: 204, json: async () => ({}) }
  }
  async function* lines() {
    yield* ['mexerica-card:glm', KEY]
  }
  await runOpenCodeLoginV2({
    server: SERVER,
    lines: lines(),
    emit: (f) => frames.push(f),
    fetchImpl,
  })

  assert.deepEqual(
    frames[0].options.slice(0, 1).map(({ value }) => value),
    ['mexerica-card:glm'],
  )
  const save = calls.find(({ method }) => method === 'POST')
  assert.equal(save.url, `${SERVER.base}/api/integration/zai/connect/key`)
  assert.deepEqual(JSON.parse(save.body), { key: KEY })
  assert.equal(frames.at(-1).type, 'authenticated')
  withoutKey(frames)
})

test('another address never gets the previous key, even when saving the new one fails', async () => {
  const { dir, file } = await tempConfig()
  const before = otherProvider('https://old.example/v1')
  const after = otherProvider('https://new.example/v1')
  assert.notEqual(before, after)
  try {
    await login(['mexerica-card:other', 'https://old.example/v1', KEY, 'm'], { configFile: file })
    const failed = await loginWith(file, (pathname, method) =>
      method === 'PUT' ? json(false) : undefined,
    )(['mexerica-card:other', 'https://new.example/v1', 'sk-new', 'm'])
    assert.ok(failed.error)
    let config = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(config.provider[before].options.baseURL, 'https://old.example/v1')
    assert.equal(config.provider[after].options.baseURL, 'https://new.example/v1')
    assert.ok(!failed.calls.some(({ method }) => method === 'DELETE'))

    const done = await loginWith(file)([
      'mexerica-card:other',
      'https://new.example/v1',
      'sk-new',
      'm',
    ])
    assert.equal(done.error, undefined)
    config = JSON.parse(await readFile(file, 'utf8'))
    assert.deepEqual(
      Object.keys(config.provider).filter((id) => id.startsWith('mexerica-other')),
      [after],
    )
    const order = done.calls
      .filter(({ url }) => url.startsWith(`${SERVER.base}/auth/`))
      .map(({ url, method }) => `${method} ${url.slice(SERVER.base.length)}`)
    assert.deepEqual(order, [`PUT /auth/${after}`, `DELETE /auth/${before}`])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

/** A sign-in whose OpenCode answers some calls otherwise. */
function loginWith(configFile, answer = () => undefined) {
  return async (answers) => {
    const frames = []
    const calls = []
    const fetchImpl = async (url, init = {}) => {
      const { origin, pathname } = new URL(url)
      calls.push({ url: String(url), method: init.method })
      if (origin !== SERVER.base) return json({ data: [] })
      const special = answer(pathname, init.method)
      if (special) return special
      if (pathname === '/provider') return json(PROVIDERS)
      if (pathname === '/provider/auth') return json({})
      return json(true)
    }
    async function* lines() {
      yield* answers
    }
    let error
    await runOpenCodeLogin({
      server: SERVER,
      lines: lines(),
      emit: (frame) => frames.push(frame),
      fetchImpl,
      configFile,
    }).catch((cause) => (error = cause))
    return { frames, calls, error }
  }
}

test('a config that is not a JSON object is refused before the key is saved', async () => {
  const { dir, file } = await tempConfig()
  try {
    await mkdir(join(dir, 'opencode'))
    await writeFile(file, 'null')
    const { calls, error } = await login(['mexerica-card:maritaca', KEY], { configFile: file })
    assert.equal(error?.message, 'OpenCode config is not plain JSON')
    assert.equal(saves(calls).length, 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
