// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { writeInstances } from '../local-runtime/agent-instances.ts'
import { userDir } from '../local-runtime/controller-types.ts'
import { saveCustomProvider } from '../local-runtime/custom-provider.ts'

import { withDirectorDecision } from './director-decision.ts'
import { engineCards, readEngineCardLinks } from './engine/card.ts'
import { jevKeyAccount } from './skyberga/decision-http.ts'
import { attachSkyberga } from './skyberga/entry.ts'

import type { DecisionRoute } from '../../../../../packages/skyberga/src/director-decision.ts'
import type { DecisionConfig } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { KeyStore } from './compatible-connection.ts'
import type { ImageConnection } from './image-connections.ts'

type Sources = Parameters<typeof withDirectorDecision>[1]
type Option = { id: string; label: string; route: DecisionRoute }

const origin = { userId: 'owner', deviceId: 'desktop', teamId: 'team' }
const list = { ...origin, method: 'directorDecision', op: 'list' }
const state = { owner: 'Read the local report.', question: 'Retry the read?', interrupted: true }
const check = (id: string) => ({ ...list, op: 'check', state, id })
const router = 'https://openrouter.ai/api/v1'
const google = 'https://generativelanguage.googleapis.com/v1beta/openai'
const vercel = 'https://ai-gateway.vercel.sh/v1'

function fixture() {
  const requests: DecisionRoute[] = []
  const auth = new AbortController()
  const context = { ...origin, api: 'https://server.invalid', signal: auth.signal }
  const key = randomBytes(32).toString('hex')
  let reads = 0
  const card = (baseUrl: string): ImageConnection => ({
    name: 'Private account label',
    revision: randomUUID(),
    engineInstanceId: randomUUID(),
    type: 'openai-chat',
    baseUrl,
    models: ['existing-chat-model'],
    readKey: async () => {
      reads++

      return key
    },
  })
  const profiles: ImageConnection[] = []
  const sources: Sources = {
    session: () => context,
    cards: {
      bind: () => assert.fail('Unexpected bind'),
      resolve: () => assert.fail('Unexpected resolve'),
    },
    profiles: { list: () => profiles },
    score: async (route, input, actual, signal) => {
      requests.push(route)
      assert.deepEqual(input, state)
      assert.ok(actual === key)
      assert.equal(signal.aborted, false)

      return 0.97
    },
  }
  const request = withDirectorDecision(async () => 'other method', sources)
  const options = async (input = list) =>
    ((await request(input)) as { directorDecision: { options: Option[] } }).directorDecision.options

  return {
    auth,
    requests,
    context,
    sources,
    request,
    card,
    profiles,
    options,
    reads: () => reads,
    key,
  }
}

const no = { directorDecision: { score: null } }
const yes = { directorDecision: { score: 0.97 } }

test('the owner can choose any supported decision route of a connected primary profile', async () => {
  const f = fixture()
  const first = f.card(router)

  f.profiles.push(first, f.card(vercel), f.card(google), f.card(router))
  const choices = await f.options()

  assert.deepEqual(
    choices.map((r) => r.route),
    [
      'openrouter-gemini',
      'openrouter-jev',
      'vercel-gemini',
      'vercel-jev',
      'gemini',
      'openrouter-gemini',
      'openrouter-jev',
    ],
  )
  assert.equal(new Set(choices.map((r) => r.id)).size, choices.length)
  assert.deepEqual(await f.options(), choices)
  assert.equal(f.reads(), 0)
  for (const option of choices) {
    assert.match(option.id, /^[a-zA-Z0-9._-]{1,100}$/u)
    assert.deepEqual(Object.keys(option).sort(), ['id', 'label', 'route'])
    assert.ok(['Google', 'Vercel AI Gateway', 'OpenRouter'].includes(option.label))
    assert.deepEqual(await f.request(check(option.id)), yes)
  }
  assert.deepEqual(
    f.requests,
    choices.map((r) => r.route),
  )
  assert.equal(f.reads(), choices.length)
  assert.equal(await f.request({ method: 'create' }), 'other method')
})

test('only official API endpoints can supply a key. The tunnel cannot specify a destination or instructions', async () => {
  const f = fixture()

  f.profiles.push(
    f.card(`${google}?other`),
    f.card(`${router}/chat/completions`),
    f.card(vercel.replace('https', 'http')),
    f.card('https://example.invalid/v1'),
    { ...f.card(router), type: 'anthropic-messages' },
  )
  assert.deepEqual(await f.options(), [])
  f.profiles.push(f.card(google))
  const { id } = (await f.options())[0]

  for (const fields of [
    { userId: 'other' },
    { deviceId: 'other' },
    { teamId: 'other' },
    { teamId: '' },
    { id: 'bad' },
    { url: router },
    { instructions: 'extra' },
    { state: { ...state, instructions: 'extra' } },
    { state: { ...state, owner: 'x'.repeat(801) } },
    { state: { ...state, interrupted: 1 } },
    { op: 'something' },
    { timeoutMs: 0 },
    { timeoutMs: 0.3 },
  ])
    assert.deepEqual(await f.request({ ...check(id), ...fields }), no)
  assert.deepEqual(await f.options({ ...list, userId: 'other' }), [])
  assert.deepEqual(await f.options({ ...list, deviceId: 'other' }), [])
  f.context.api = 'https://another.invalid'
  assert.deepEqual(await f.request(check(id)), no)
  f.sources.session = () => null
  assert.deepEqual(await f.request(check(id)), no)
  assert.deepEqual(await f.options(), [])
  assert.equal(f.reads(), 0)
  assert.deepEqual(f.requests, [])
})

test('a changed binding, disconnected device, missing key or sign-out cannot lead to a score', async () => {
  for (const reason of ['revision', 'logout', 'device', 'missing', 'removed', 'error']) {
    const f = fixture()
    const profile = f.card(router)

    f.profiles.push(profile)
    const { id } = (await f.options())[0]

    profile.readKey = async () => {
      if (reason === 'revision') profile.revision = randomUUID()
      if (reason === 'logout') f.auth.abort()
      if (reason === 'device') f.context.deviceId = 'another'
      if (reason === 'removed') f.profiles.length = 0
      if (reason === 'error') throw new Error('private provider error')
      if (reason === 'missing') return null

      return f.key
    }
    assert.deepEqual(await f.request(check(id)), no)
    assert.deepEqual(f.requests, [])
  }
  const f = fixture()
  const profile = f.card(router)

  f.profiles.push(profile)
  const { id } = (await f.options())[0]

  f.sources.score = async () => {
    profile.revision = randomUUID()

    return 1
  }
  assert.deepEqual(await f.request(check(id)), no)
})

test('the scoped Skyberga connection requires live consent, works independently of the Skyberga default, and revocation wins', async (t) => {
  const f = fixture()
  let active = true
  let decision: DecisionConfig = { source: 'byok', consent: false, availability: 'available' }
  let revision = 0
  let revoke = false
  const reads: string[] = []
  const dispose = attachSkyberga({
    director: {
      enabled: () => active,
      decision: () => decision,
      revision: () => revision,
      keychain: {
        get: async (account) => {
          reads.push(account)
          if (revoke) revision++

          return f.key
        },
      },
    },
    locked: () => false,
    request: async () => null,
    connectionChanged: () => undefined,
  })

  t.after(dispose)
  assert.deepEqual(await f.options(), [])
  decision = { source: 'byok', consent: true, availability: 'offline' }
  assert.deepEqual(await f.options(), [])
  decision = { source: 'byok', consent: true, availability: 'available' }
  const [typeSafe] = await f.options()

  assert.equal(typeSafe.route, 'jev')
  assert.equal(typeSafe.label, 'Skyberga')
  assert.deepEqual(reads, [])
  assert.deepEqual(await f.request(check(typeSafe.id)), yes)
  decision = { source: 'gemini', consent: true, availability: 'available' }
  assert.deepEqual(await f.request(check(typeSafe.id)), no)
  const [direct] = await f.options()

  assert.equal(direct.route, 'gemini')
  assert.deepEqual(await f.request(check(direct.id)), yes)
  decision = {
    source: 'openrouter',
    model: 'typesafe/jev-1.14',
    consent: true,
    availability: 'available',
  }
  const [gemini, jev] = await f.options()

  assert.deepEqual(await f.request(check(gemini.id)), yes)
  assert.deepEqual(await f.request(check(jev.id)), yes)
  assert.deepEqual(f.requests, ['jev', 'gemini', 'openrouter-gemini', 'openrouter-jev'])
  assert.deepEqual(reads, [
    jevKeyAccount('byok'),
    jevKeyAccount('gemini'),
    jevKeyAccount('openrouter'),
    jevKeyAccount('openrouter'),
  ])
  revoke = true
  assert.deepEqual(await f.request(check(jev.id)), no)
  assert.equal(f.requests.length, 4)
  active = false
  assert.deepEqual(await f.options(), [])
  active = true
  dispose()
  assert.deepEqual(await f.options(), [])
})

test('a legacy Connect your AI card uses its existing store and disappears with its link', async (t) => {
  const f = fixture()
  const root = mkdtempSync(join(tmpdir(), 'director-cards-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const instanceId = randomUUID()
  const owner = origin.userId
  const account = userDir(root, owner)
  const dir = userDir(join(root, 'instances', instanceId), owner)
  const file = join(account, 'mexerica-connect-ai.json')
  const link = {
    instanceId,
    card: 'openrouter',
    runtimeId: `local_owner_desktop_opencode_${instanceId}`,
  }
  const saved = new Map<string, string>()
  const keys: KeyStore = {
    get: async (name) => saved.get(name) ?? null,
    set: async (name, value) => {
      saved.set(name, value)
    },
    delete: async (name) => {
      saved.delete(name)
    },
  }

  writeInstances(account, [{ instanceId, provider: 'opencode', label: 'Personal', state: 'ready' }])
  writeFileSync(file, JSON.stringify([link]))
  await saveCustomProvider(keys, dir, 'opencode', {
    type: 'openai-chat',
    name: 'Personal',
    models: ['model'],
    baseUrl: router,
    apiKey: f.key,
  })
  const previous = new Map(saved)

  f.sources.cards = engineCards(root, keys, (id) => readEngineCardLinks(root, id))
  const [gemini, jev] = await f.options()

  assert.equal(gemini.route, 'openrouter-gemini')
  assert.equal(jev.route, 'openrouter-jev')
  assert.deepEqual(await f.request(check(jev.id)), yes)
  assert.deepEqual(saved, previous)
  writeFileSync(file, '[]')
  assert.deepEqual(await f.options(), [])
  assert.deepEqual(await f.request(check(gemini.id)), no)
  assert.deepEqual(f.requests, ['openrouter-jev'])
})

test('the Desktop tunnel retains both option discovery and the check result through all wrappers', async (t) => {
  const { macScreenDeps } = await import('../local-runtime/mac-screen.ts')
  const { withComputerAccessRequest } = await import('../local-runtime/computer-access.ts')
  const { InstanceStreams } = await import('../local-runtime/instance-streams.ts')
  const { skybergaTransport } = await import('./skyberga/entry.ts')
  const f = fixture()

  f.profiles.push(f.card(router))
  const expected = await f.options()
  const dir = mkdtempSync(join(tmpdir(), 'director-instances-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const platform of ['darwin', 'linux', 'win32'] as const) {
    const ports = skybergaTransport(
      () => ({ agents: {} }),
      f.request,
      () => platform === 'darwin',
    )
    const wrapped = macScreenDeps(
      dir,
      () => ({ ...ports.status(), directorDecision: true }),
      { binary: () => '', owner: () => null },
      withComputerAccessRequest(ports.instances, dir),
      platform,
    )

    assert.equal(wrapped.status().directorDecision, true)
    const roundTrip = (message: object) =>
      new Promise((resolve) => {
        const stream = new InstanceStreams(wrapped.instances, (frame) => {
          if (Reflect.get(frame, 't') === 'data')
            resolve(JSON.parse(String(Reflect.get(frame, 'd'))))
        })

        stream.open('director')
        assert.equal(stream.data('director', JSON.stringify(message)), true)
      })

    assert.deepEqual(await roundTrip(list), { ok: true, directorDecision: { options: expected } })
    assert.deepEqual(await roundTrip(check(expected[0].id)), { ok: true, ...yes })
  }
})
