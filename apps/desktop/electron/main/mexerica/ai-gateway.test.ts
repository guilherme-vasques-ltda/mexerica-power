import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, test } from 'node:test'

import {
  createMexericaAi,
  MEXERICA_AI_KEY_ENV,
  mexericaAiOpenCodeConfig,
  offeredModels,
} from './ai-gateway.ts'

import type { MexericaAi, MexericaAiAccount } from './ai-gateway.ts'

const USER = '64b5f1c2e4b0a1d2c3e4f5aa'
const SESSION = 'session-token-fixture'
const API = 'https://api.example.test'
const cleanup: (() => void)[] = []

afterEach(() => {
  for (const done of cleanup.splice(0)) done()
})

function home(user = USER) {
  const root = mkdtempSync(path.join(tmpdir(), 'mexerica-ai-'))
  const agentHome = path.join(root, 'users', user, 'opencode-home')

  mkdirSync(agentHome, { recursive: true })
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))

  return agentHome
}

const configOf = (agentHome: string) =>
  JSON.parse(
    readFileSync(path.join(agentHome, '.config', 'opencode', 'opencode.json'), 'utf8'),
  ) as {
    provider?: Record<string, { options: { baseURL: string; apiKey: string }; models: object }>
    model?: string
  }

type Call = { url: string; init?: RequestInit }

function backend(offer: unknown, respond?: (call: Call) => Response) {
  const calls: Call[] = []
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init }

    calls.push(call)
    if (String(url).endsWith('/mexerica-ai/capabilities')) return Response.json(offer)

    return respond?.(call) ?? new Response('not found', { status: 404 })
  }) as typeof fetch

  return { calls, impl }
}

function ai(account: Partial<MexericaAiAccount>, fetchImpl: typeof fetch): MexericaAi {
  const made = createMexericaAi({
    account: () => Promise.resolve({ api: API, token: SESSION, userId: USER, ...account }),
    fetch: fetchImpl,
  })

  cleanup.push(() => made.close())

  return made
}

const on = { mexericaAi: { version: 1, models: ['mexerica', 'mexerica-rapido', '../bad'] } }

test('the server offer lists only valid route names, and nothing when it is off', async () => {
  assert.deepEqual(
    await offeredModels({ api: API, token: SESSION, userId: USER }, backend(on).impl),
    ['mexerica', 'mexerica-rapido'],
  )
  assert.deepEqual(
    await offeredModels({ api: API, token: SESSION, userId: USER }, backend({}).impl),
    [],
  )
  assert.deepEqual(
    await offeredModels({ api: API, token: null, userId: USER }, backend(on).impl),
    [],
  )
  const olderServer = (() =>
    Promise.resolve(new Response('Not found', { status: 404 }))) as typeof fetch

  assert.deepEqual(await offeredModels({ api: API, token: SESSION, userId: USER }, olderServer), [])
})

test('OpenCode gets the entry and a key, never the session', async () => {
  const agentHome = home()
  const env = await ai({}, backend(on).impl).prepare('opencode', agentHome)
  const entry = configOf(agentHome).provider?.mexerica

  assert.ok(env[MEXERICA_AI_KEY_ENV])
  assert.notEqual(env[MEXERICA_AI_KEY_ENV], SESSION)
  assert.match(entry?.options.baseURL ?? '', /^http:\/\/127\.0\.0\.1:\d+\/v1$/u)
  assert.equal(entry?.options.apiKey, `{env:${MEXERICA_AI_KEY_ENV}}`)
  assert.deepEqual(Object.keys(entry?.models ?? {}), ['mexerica', 'mexerica-rapido'])
  assert.doesNotMatch(
    readFileSync(path.join(agentHome, '.config', 'opencode', 'opencode.json'), 'utf8'),
    new RegExp(SESSION),
  )
})

test('with the flag off the entry goes away and no key is handed out', async () => {
  const agentHome = home()
  const file = path.join(agentHome, '.config', 'opencode', 'opencode.json')

  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(
    file,
    JSON.stringify({
      model: 'mexerica/mexerica',
      provider: { mexerica: { options: {} }, other: { options: { baseURL: 'https://x' } } },
    }),
  )
  const env = await ai({}, backend({}).impl).prepare('opencode', agentHome)

  assert.deepEqual(env, {})
  assert.deepEqual(configOf(agentHome), {
    provider: { other: { options: { baseURL: 'https://x' } } },
  })
})

test('another account’s runtime, and other agents, get nothing', async () => {
  const theirs = home('64b5f1c2e4b0a1d2c3e4f5bb')
  const made = ai({}, backend(on).impl)

  assert.deepEqual(await made.prepare('opencode', theirs), {})
  assert.deepEqual(await made.prepare('codex', home()), {})
})

test('the relay signs with the session and refuses anyone without the key', async () => {
  const agentHome = home()
  const { calls, impl } = backend(
    on,
    () =>
      new Response('data: {"model":"mexerica"}\n\n', {
        headers: { 'content-type': 'text/event-stream', 'cf-aig-log-id': 'x' },
      }),
  )
  const made = ai({}, impl)
  const env = await made.prepare('opencode', agentHome)
  const url = `${configOf(agentHome).provider?.mexerica?.options.baseURL}/chat/completions`
  const body = JSON.stringify({ model: 'mexerica', stream: true, messages: [] })

  const refused = await fetch(url, {
    method: 'POST',
    body,
    headers: { Authorization: 'Bearer wrong' },
  })

  assert.equal(refused.status, 401)
  const res = await fetch(url, {
    method: 'POST',
    body,
    headers: { Authorization: `Bearer ${env[MEXERICA_AI_KEY_ENV]}` },
  })

  assert.equal(res.status, 200)
  assert.equal(await res.text(), 'data: {"model":"mexerica"}\n\n')
  assert.equal(res.headers.get('cf-aig-log-id'), null)
  const forwarded = calls.find((call) => call.url.endsWith('/chat/completions'))

  assert.equal(forwarded?.url, `${API}/mexerica-ai/v1/chat/completions`)
  assert.equal(new Headers(forwarded?.init?.headers).get('authorization'), `Bearer ${SESSION}`)
})

test('a key stops working once another account signs in', async () => {
  const agentHome = home()
  let userId = USER
  const made = createMexericaAi({
    account: () => Promise.resolve({ api: API, token: SESSION, userId }),
    fetch: backend(on, () => Response.json({})).impl,
  })

  cleanup.push(() => made.close())
  const env = await made.prepare('opencode', agentHome)
  const url = `${configOf(agentHome).provider?.mexerica?.options.baseURL}/models`

  userId = '64b5f1c2e4b0a1d2c3e4f5bb'
  const res = await fetch(url, { headers: { Authorization: `Bearer ${env[MEXERICA_AI_KEY_ENV]}` } })

  assert.equal(res.status, 401)
})

test('the OpenCode entry keeps the person’s own providers and their pick', () => {
  const config = { model: 'anthropic/claude', provider: { anthropic: { options: {} } } }

  assert.deepEqual(mexericaAiOpenCodeConfig(config, null), config)
  assert.equal(
    mexericaAiOpenCodeConfig(config, { baseURL: 'http://127.0.0.1:1/v1', models: ['m'] }).model,
    'anthropic/claude',
  )
})
