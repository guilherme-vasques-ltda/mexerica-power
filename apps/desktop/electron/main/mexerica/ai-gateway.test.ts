import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, test } from 'node:test'

import {
  createMexericaAi,
  probeExtras,
  MEXERICA_AI_KEY_ENV,
  MEXERICA_AI_TURN_HEADER,
  mexericaAiConfigFile,
  namesModel,
  offeredModels,
  withMexericaAi,
} from './ai-gateway.ts'

import type { MexericaAi, MexericaAiAccount } from './ai-gateway.ts'
import type { RuntimeProcess } from '../local-runtime/controller-types.ts'
import type { OpenabProcessOptions, RunningRuntime } from '../local-runtime/openab-process.ts'

const USER = '64b5f1c2e4b0a1d2c3e4f5aa'
const OTHER = '64b5f1c2e4b0a1d2c3e4f5bb'
const SESSION = 'session-token-fixture'
const TURN = 'turn-token-fixture'
const API = 'https://api.example.test'
const FOLDER = 'a'.repeat(32)
const cleanup: (() => void)[] = []

afterEach(() => {
  for (const done of cleanup.splice(0)) done()
})

/** An agent home and OpenAB home as the app lays them out, with one turn's token written. */
function launch(user = USER) {
  const root = mkdtempSync(path.join(tmpdir(), 'mexerica-ai-'))
  const agentHome = path.join(root, 'users', user, 'opencode-home')
  const openabHome = path.join(root, 'openab')
  const turn = path.join(openabHome, '.openab', 'credentials', FOLDER)

  mkdirSync(agentHome, { recursive: true })
  mkdirSync(turn, { recursive: true })
  writeFileSync(path.join(turn, 'MEXERICA_AI_TOKEN'), `${TURN}\n`)
  writeFileSync(path.join(turn, 'NUPHOS_TOKEN'), 'conversation-token-fixture\n')
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))

  return { provider: 'opencode', agentHome, openabHome, turn, root }
}

type Entry = {
  options: { baseURL: string; apiKey: string; headers: Record<string, string> }
  models: object
}
const ourConfig = (agentHome: string) =>
  JSON.parse(readFileSync(mexericaAiConfigFile(agentHome), 'utf8')) as {
    provider: Record<string, Entry>
    model?: string
  }
const entryOf = (agentHome: string) => ourConfig(agentHome).provider['mexerica-ai']

type Call = { url: string; init?: RequestInit }

function backend(offer: unknown, respond?: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init }

    calls.push(call)
    if (String(url).endsWith('/mexerica-ai/capabilities')) return Response.json(offer)

    return (await respond?.(call)) ?? new Response('not found', { status: 404 })
  }) as typeof fetch

  return { calls, impl }
}

function ai(
  fetchImpl: typeof fetch,
  account: () => Partial<MexericaAiAccount> = () => ({}),
): MexericaAi {
  const made = createMexericaAi({
    account: () => Promise.resolve({ api: API, token: SESSION, userId: USER, ...account() }),
    fetch: fetchImpl,
  })

  cleanup.push(() => made.close())

  return made
}

const on = { mexericaAi: { version: 1, models: ['mexerica', 'mexerica-rapido', '../bad'] } }

const ask = (
  env: Record<string, string>,
  agentHome: string,
  turn: string | undefined,
  route = '/chat/completions',
) =>
  fetch(`${entryOf(agentHome)?.options.baseURL}${route}`, {
    method: route === '/models' ? 'GET' : 'POST',
    ...(route === '/models' ? {} : { body: JSON.stringify({ model: 'mexerica', messages: [] }) }),
    headers: {
      Authorization: `Bearer ${env[MEXERICA_AI_KEY_ENV]}`,
      ...(turn === undefined ? {} : { [MEXERICA_AI_TURN_HEADER]: turn }),
    },
  })

test('the server offer lists only valid route names, and nothing when it is off', async () => {
  const account = { api: API, token: SESSION, userId: USER }

  assert.deepEqual(await offeredModels(account, backend(on).impl), ['mexerica', 'mexerica-rapido'])
  assert.deepEqual(await offeredModels(account, backend({}).impl), [])
  assert.deepEqual(await offeredModels({ ...account, token: null }, backend(on).impl), [])
  const olderServer = (() =>
    Promise.resolve(new Response('Not found', { status: 404 }))) as typeof fetch

  assert.deepEqual(await offeredModels(account, olderServer), [])
})

test('OpenCode gets our own config file and a key, never the session', async () => {
  const run = launch()
  const { env } = await ai(backend(on).impl).start(run)
  const entry = entryOf(run.agentHome)

  assert.ok(env[MEXERICA_AI_KEY_ENV])
  assert.notEqual(env[MEXERICA_AI_KEY_ENV], SESSION)
  assert.equal(env.OPENCODE_CONFIG, mexericaAiConfigFile(run.agentHome))
  assert.match(entry?.options.baseURL ?? '', /^http:\/\/127\.0\.0\.1:\d+\/v1$/u)
  assert.equal(entry?.options.apiKey, `{env:${MEXERICA_AI_KEY_ENV}}`)
  assert.deepEqual(entry?.options.headers, {
    [MEXERICA_AI_TURN_HEADER]: '{env:OPENAB_CREDENTIALS_DIR}',
  })
  assert.deepEqual(Object.keys(entry?.models ?? {}), ['mexerica', 'mexerica-rapido'])
  assert.doesNotMatch(readFileSync(env.OPENCODE_CONFIG ?? '', 'utf8'), new RegExp(SESSION))
})

test('a new Bot starts on the first IA do Mexerica model, never on a free third-party one', async () => {
  const run = launch()

  await ai(backend(on).impl).start(run)
  assert.equal(ourConfig(run.agentHome).model, 'mexerica-ai/mexerica')
})

test('a model the person named in their own OpenCode files stays the default', async () => {
  for (const [name, text] of [
    ['opencode.json', '{ "model": "anthropic/claude-sonnet" }'],
    [
      'opencode.jsonc',
      '{\n  // mine\n  "provider": { "x": { "model": "n" } },\n  "model": "x/y",\n}\n',
    ],
  ] as const) {
    const run = launch()
    const file = path.join(run.agentHome, '.config', 'opencode', name)

    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, text)
    await ai(backend(on).impl).start(run)
    assert.equal(ourConfig(run.agentHome).model, undefined)
    assert.ok(entryOf(run.agentHome))
  }
})

test('only a top-level model counts as the person’s own default', () => {
  assert.equal(namesModel('{ "model": "a/b" }'), true)
  assert.equal(namesModel('{ "model": "" }'), false)
  assert.equal(namesModel('{ "agent": { "build": { "model": "a/b" } } }'), false)
  assert.equal(namesModel('{ "x": "model", "small_model": "a/b" }'), false)
  assert.equal(namesModel('{ /* "model": "a/b" */ "theme": "dark" } // "model": "c/d"'), false)
  assert.equal(namesModel('not json'), false)
})

test('the person’s own OpenCode files are never written, on or off', async () => {
  const run = launch()
  const file = path.join(run.agentHome, '.config', 'opencode', 'opencode.jsonc')
  const theirs = `{
  // my own provider, by hand
  "model": "mexerica/mine",
  "provider": { "mexerica": { "options": { "baseURL": "https://mine.example" } } },
}
`

  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, theirs)
  for (const offer of [on, {}]) {
    await ai(backend(offer).impl).start(run)
    assert.equal(readFileSync(file, 'utf8'), theirs)
  }
})

test('a provider of the person’s own under our name stays theirs: nothing is offered', async () => {
  const run = launch()
  const file = path.join(run.agentHome, '.config', 'opencode', 'opencode.json')

  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, '{ "provider": { "mexerica-ai": {} } }')
  assert.deepEqual((await ai(backend(on).impl).start(run)).env, {})
})

test('with the flag off no key is handed out', async () => {
  assert.deepEqual((await ai(backend({}).impl).start(launch())).env, {})
})

test('another account’s runtime, and other agents, get nothing', async () => {
  const made = ai(backend(on).impl)

  assert.deepEqual((await made.start(launch(OTHER))).env, {})
  assert.deepEqual((await made.start({ ...launch(), provider: 'codex' })).env, {})
})

test('the relay sends the turn’s own token, and only for this runtime’s turns', async () => {
  const run = launch()
  const { calls, impl } = backend(
    on,
    () =>
      new Response('data: {"model":"mexerica"}\n\n', {
        headers: { 'content-type': 'text/event-stream', 'cf-aig-log-id': 'x' },
      }),
  )
  const { env } = await ai(impl).start(run)

  assert.equal((await ask({ [MEXERICA_AI_KEY_ENV]: 'wrong' }, run.agentHome, run.turn)).status, 401)
  for (const turn of [
    undefined,
    'relative/folder',
    path.join(run.root, 'elsewhere', FOLDER),
    path.join(path.dirname(run.turn), '..', 'credentials', '..', FOLDER),
    path.join(path.dirname(run.turn), 'b'.repeat(32)),
  ]) {
    const res = await ask(env, run.agentHome, turn)

    assert.equal(res.status, 401, String(turn))
  }
  const res = await ask(env, run.agentHome, run.turn)

  assert.equal(res.status, 200)
  assert.equal(await res.text(), 'data: {"model":"mexerica"}\n\n')
  assert.equal(res.headers.get('cf-aig-log-id'), null)
  const forwarded = calls.filter((call) => call.url.endsWith('/chat/completions'))

  assert.equal(forwarded.length, 1)
  assert.equal(forwarded[0]?.url, `${API}/mexerica-ai/v1/chat/completions`)
  assert.equal(new Headers(forwarded[0]?.init?.headers).get('authorization'), `Bearer ${TURN}`)
  assert.doesNotMatch(JSON.stringify(forwarded), /conversation-token-fixture/u)
})

test('the relay never sends the conversation token: a turn without its own token gets nothing', async () => {
  const run = launch()
  const { calls, impl } = backend(on, () => Response.json({ data: [] }))
  const { env } = await ai(impl).start(run)

  rmSync(path.join(run.turn, 'MEXERICA_AI_TOKEN'))
  assert.equal((await ask(env, run.agentHome, run.turn)).status, 401)
  assert.equal(calls.filter((call) => !call.url.endsWith('/capabilities')).length, 0)
})

test('an OpenCode config the person chose for the runtime is kept: nothing is offered', async () => {
  const run = launch()
  const given: OpenabProcessOptions[] = []
  const fake: RuntimeProcess = {
    start: (options) => {
      given.push(options)

      return Promise.resolve({} as RunningRuntime)
    },
    stop: () => Promise.resolve(),
    onExit: () => () => {},
  }
  const options = { ...run, secretEnv: { OPENCODE_CONFIG: '/theirs.json' } }

  await withMexericaAi(fake, ai(backend(on).impl)).start(options as unknown as OpenabProcessOptions)
  assert.deepEqual(given[0]?.secretEnv, { OPENCODE_CONFIG: '/theirs.json' })
})

test('a key ends with its runtime: on exit, on stop, and a new start gets a new one', async () => {
  const run = launch()
  const made = ai(backend(on, () => Response.json({ data: [] })).impl)
  const exits: ((code: number | null) => void)[] = []
  const given: OpenabProcessOptions[] = []
  const fake: RuntimeProcess = {
    start: (options) => {
      given.push(options)

      return Promise.resolve({} as RunningRuntime)
    },
    stop: () => Promise.resolve(),
    onExit: (listener) => {
      exits.push(listener)

      return () => {}
    },
  }
  const wrapped = withMexericaAi(fake, made)
  const options = { ...run, secretEnv: {} } as unknown as OpenabProcessOptions

  await wrapped.start(options)
  const first = given[0]?.secretEnv ?? {}

  assert.equal((await ask(first, run.agentHome, run.turn, '/models')).status, 200)
  for (const exit of exits) exit(1)
  assert.deepEqual((await made.probe('opencode', run.agentHome)).models, [])

  await wrapped.start(options)
  const second = given[1]?.secretEnv ?? {}

  assert.notEqual(second[MEXERICA_AI_KEY_ENV], first[MEXERICA_AI_KEY_ENV])
  assert.equal((await ask(first, run.agentHome, run.turn, '/models')).status, 401)
  assert.equal((await ask(second, run.agentHome, run.turn, '/models')).status, 200)
  await wrapped.stop()
  await assert.rejects(ask(second, run.agentHome, run.turn, '/models'))
})

test('signing out ends every key, even when the same account signs back in', async () => {
  const run = launch()
  let release = () => {}
  const held = new Promise<Response>((resolve) => {
    release = () => resolve(Response.json({}))
  })
  const made = ai(backend(on, () => held).impl)

  made.follow(USER)
  const { env } = await made.start(run)
  const pending = ask(env, run.agentHome, run.turn).then(
    (res) => res.status,
    () => 'aborted',
  )

  await new Promise((resolve) => setTimeout(resolve, 50))
  made.follow(null)
  release()
  assert.notEqual(await pending, 200)
  made.follow(USER)
  await made.start(run)
  const again = entryOf(run.agentHome)?.options.baseURL

  assert.notEqual(again, undefined)
  const res = await fetch(`${again}/models`, {
    headers: {
      Authorization: `Bearer ${env[MEXERICA_AI_KEY_ENV]}`,
      [MEXERICA_AI_TURN_HEADER]: run.turn,
    },
  }).catch(() => null)

  assert.notEqual(res?.status, 200)
})

test('a start that began before a sign-out hands nothing out', async () => {
  const run = launch()
  const box: { made?: MexericaAi } = {}
  const fetchImpl = (async (url: string | URL | Request) => {
    box.made?.follow(null)

    return String(url).endsWith('/capabilities') ? Response.json(on) : Response.json({})
  }) as typeof fetch

  const made = ai(fetchImpl)

  box.made = made
  made.follow(USER)
  assert.deepEqual((await made.start(run)).env, {})
})

test('a cut stream reaches OpenCode as a failure, not as a finished answer', async () => {
  const run = launch()
  const { env } = await ai(
    backend(on, () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[]}\n\n'))
          setTimeout(() => controller.error(new Error('cut')), 20)
        },
      })

      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    }).impl,
  ).start(run)
  const res = await ask(env, run.agentHome, run.turn)

  await assert.rejects(res.text())
})

test('the probe lists IA do Mexerica only while a runtime can use it, beside custom models', async () => {
  const run = launch()
  const made = ai(backend(on).impl)

  assert.deepEqual(await made.probe('opencode', run.agentHome), { env: {}, models: [] })
  const grant = await made.start(run)
  const probe = await made.probe('opencode', run.agentHome)

  assert.deepEqual(probe.models, ['mexerica-ai/mexerica', 'mexerica-ai/mexerica-rapido'])
  assert.equal(probe.env.OPENCODE_CONFIG, mexericaAiConfigFile(run.agentHome))
  assert.notEqual(probe.env[MEXERICA_AI_KEY_ENV], grant.env[MEXERICA_AI_KEY_ENV])
  assert.deepEqual(probeExtras({ env: { A: '1' }, models: ['custom/m'] }, probe).models, [
    'custom/m',
    'mexerica-ai/mexerica',
    'mexerica-ai/mexerica-rapido',
  ])
  assert.equal(probeExtras(undefined, probe).models, undefined)
  grant.release()
  assert.deepEqual((await made.probe('opencode', run.agentHome)).models, [])
})
