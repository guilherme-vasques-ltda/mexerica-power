import '../main/mexerica/engine/test-enabled.ts'

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mock, test } from 'node:test'

import type { LocalEngine } from '../../src/mexerica/engine/contract'
import type { IpcMainInvokeEvent } from 'electron'

const instanceId = randomUUID()
const source = `local_owner_mac_opencode_${instanceId}`
const runtimeId = `local_owner_mac_mexerica-engine_engine-${randomUUID()}`
const frame = { url: 'app://./index.html#/settings' }
const event = { senderFrame: frame, sender: { mainFrame: frame } } as unknown as IpcMainInvokeEvent
let capabilities = 0
let protocol = 'openai-chat'
let connects = 0
let selected = ''
let sourceInstanceId = ''
let api = ''
let confirmLegacy = () => false
let legacySession: AbortController | undefined
const legacyWrites: unknown[][] = []
let canSwitchProfiles = false
let cardsOff: string[] = []
let profiles: LocalEngine['profiles'] = []
const posts: unknown[] = []
const entry = () => ({
  id: runtimeId,
  provider: 'mexerica-engine',
  local: {
    online: true,
    signedIn: true,
    ownerUserId: 'owner',
    deviceId: 'mac',
    engine: { origin: 'embedded', sourceInstanceId, model: selected },
  },
})
const linked = { card: 'other', instanceId, runtimeId: source }
const declared = {
  engineIssue: undefined,
  engineCatalog: {
    current: () => ({ profiles }),
    connect: (_setup: unknown, model: string, id: string) => {
      connects++
      selected = model
      sourceInstanceId = id

      return Promise.resolve({ runtimeId })
    },
    legacyForApproval: (id: string) => (id === instanceId ? { ref: 'legacy-version' } : undefined),
    adoptLegacy: async (id: string, ref: string) => {
      legacyWrites.push([id, ref])
      sourceInstanceId = id

      return { runtimeId }
    },
  },
  getLocalRuntimeState: () => ({
    instanceProviders: { [instanceId]: { type: protocol, name: 'Saved', models: ['demo'] } },
  }),
}

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../account-request.ts', {
  namedExports: { stillCurrent: ({ signal }: { signal: AbortSignal }) => signal.throwIfAborted() },
})
mock.module('../app-dialog.ts', { namedExports: { showAppDialog: async () => confirmLegacy() } })
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({
      api,
      token: 'fixture',
      userId: 'owner',
      signal: legacySession?.signal ?? new AbortController().signal,
    }),
    callJson: async (method: string, path: string, body: unknown) => {
      if (method === 'GET') {
        assert.equal(path, '/agent/bots/capabilities')

        return capabilities === 1
          ? {
              mexericaEngine: 1,
              mexericaEnginePlatforms: [process.platform],
              ...(canSwitchProfiles ? { mexericaEngineProfileSwitch: 1 } : {}),
              ...(cardsOff.length ? { mexericaEngineCardsOff: cardsOff } : {}),
            }
          : { roleAvatars: true }
      }
      posts.push({ method, path, body })

      return { runtimeId }
    },
  },
})
mock.module('../atlas/boxes.ts', {
  namedExports: { createDeviceAgent: assert.fail, removeDeviceAgent: assert.fail },
})
mock.module('../atlas/runtime-instances.ts', {
  namedExports: { listRuntimeInstances: async () => [entry()] },
})
mock.module('../main/device-identity.ts', {
  namedExports: { readDeviceIdentity: () => ({ deviceId: 'mac' }) },
})
mock.module('../main/local-runtime/index.ts', { namedExports: declared })
mock.module('./connect-ai.ts', {
  namedExports: { readLinks: () => [linked], writeLinks: assert.fail },
})

const { engineChannels } = await import('./engine-choice.ts')
const { engineActive, acceptEngineOffer, engineCardsOff, modelListEnabled, profileSwitchEnabled } =
  await import('../main/mexerica/engine/activation.ts')
const resolve = engineChannels['agent:engineDefault']

test('an enabled build drops the previous offer on an older server, an outage or a session change', () => {
  const first = new AbortController()
  const other = new AbortController()
  const features = { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] }

  for (const unsupported of [{}, null, { mexericaEngine: 0 }, { mexericaEngine: '1' }]) {
    assert.equal(acceptEngineOffer(first.signal, features), true)
    assert.equal(engineActive(other.signal), false)
    assert.equal(acceptEngineOffer(first.signal, unsupported), false)
    assert.equal(engineActive(first.signal), false)
  }
  assert.equal(acceptEngineOffer(first.signal, features), true)
  first.abort()
  assert.equal(engineActive(first.signal), false)
  assert.equal(acceptEngineOffer(first.signal, features), false)
})

test('profile switches are separate from the original engine capability and die with the session', () => {
  const first = new AbortController()
  const features = { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] }

  assert.equal(acceptEngineOffer(first.signal, features), true)
  assert.equal(profileSwitchEnabled(first.signal), false)
  assert.equal(
    acceptEngineOffer(first.signal, { ...features, mexericaEngineProfileSwitch: 1 }),
    true,
  )
  assert.equal(profileSwitchEnabled(first.signal), true)
  first.abort()
  assert.equal(profileSwitchEnabled(first.signal), false)
})

test('model preferences and alternate models are negotiated separately per session', () => {
  const account = new AbortController()
  const features = { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] }

  assert.equal(acceptEngineOffer(account.signal, features), true)
  assert.equal(modelListEnabled(account.signal), false)
  assert.equal(acceptEngineOffer(account.signal, { ...features, mexericaEngineModelList: 1 }), true)
  assert.equal(modelListEnabled(account.signal), true)
  assert.equal(modelListEnabled(new AbortController().signal), false)
  account.abort()
  assert.equal(modelListEnabled(account.signal), false)
})

test('cards the server took out are read per session and fall back to none', () => {
  const account = new AbortController()
  const features = { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] }

  assert.equal(acceptEngineOffer(account.signal, features), true)
  assert.deepEqual([...engineCardsOff(account.signal)], [])
  acceptEngineOffer(account.signal, {
    ...features,
    mexericaEngineCardsOff: ['impossibl', 7, null],
  })
  assert.deepEqual([...engineCardsOff(account.signal)], ['impossibl'])
  assert.deepEqual([...engineCardsOff(new AbortController().signal)], [])
  acceptEngineOffer(account.signal, { ...features, mexericaEngineCardsOff: 'impossibl' })
  assert.deepEqual([...engineCardsOff(account.signal)], [])
  acceptEngineOffer(account.signal, { ...features, mexericaEngineCardsOff: ['impossibl'] })
  account.abort()
  assert.deepEqual([...engineCardsOff(account.signal)], [])
})

test('the Desktop only requests a negotiated switch to a ready sibling connection', async () => {
  const change = engineChannels['agent:engineChange']
  const alternate = `local_owner_mac_mexerica-engine_engine-${randomUUID()}`
  const input = { teamId: 'team', sessionId: 'bot', fromRuntimeId: runtimeId, runtimeId: alternate }
  const base = {
    instanceId: 'engine-one',
    label: 'Fixture',
    model: 'demo',
    primary: true,
    ready: true,
    card: 'maritaca',
    kind: 'card',
  } as const

  profiles = [
    { ...base, runtimeId },
    { ...base, runtimeId: alternate, instanceId: 'engine-two', card: 'glm' },
  ]
  capabilities = 1
  try {
    await assert.rejects(change(event, input))
    canSwitchProfiles = true
    await assert.rejects(change(event, input))
    profiles[1] = { ...profiles[1], card: 'maritaca', ready: false }
    await assert.rejects(change(event, input))
    assert.deepEqual(posts, [])
    profiles[1].ready = true
    await change(event, input)
    assert.deepEqual(posts, [
      {
        method: 'POST',
        path: '/agent/bots/bot/engine',
        body: { teamId: 'team', fromRuntimeId: runtimeId, runtimeId: alternate },
      },
    ])
  } finally {
    canSwitchProfiles = false
    profiles = []
    posts.length = 0
  }
})

test('legacy adoption needs native approval for a specific source and the same live session', async () => {
  const adopt = engineChannels['agent:engineAdoptLegacy']
  const previousApi = api

  api = 'https://fixture.invalid'
  capabilities = 1
  legacySession = new AbortController()
  try {
    await assert.rejects(adopt(event, 'team', 'unknown'))
    assert.equal(await adopt(event, 'team', instanceId), null)
    confirmLegacy = () => {
      legacySession?.abort()

      return true
    }
    await assert.rejects(adopt(event, 'team', instanceId), { name: 'AbortError' })
    assert.deepEqual(legacyWrites, [])
    legacySession = new AbortController()
    confirmLegacy = () => true
    assert.deepEqual(await adopt(event, 'team', instanceId), { runtimeId })
    assert.deepEqual(legacyWrites, [[instanceId, 'legacy-version']])
  } finally {
    api = previousApi
    legacySession = undefined
    legacyWrites.length = 0
    sourceInstanceId = ''
    confirmLegacy = () => false
  }
})

test('a rejected key never reaches the catalog and the ready profile still needs server confirmation', async (t) => {
  const connect = engineChannels['agent:engineConnect']
  const input = {
    card: 'other' as const,
    label: 'Direct',
    value: {
      type: 'openai-chat' as const,
      name: 'Direct',
      baseUrl: 'https://provider.invalid',
      models: ['demo'],
      apiKey: 'fixture-rejected',
    },
  }

  capabilities = 1
  const before = connects
  let accepted = false
  const proof = t.mock.method(
    globalThis,
    'fetch',
    async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      assert.equal(String(url), `${input.value.baseUrl}/models`)
      assert.equal(init?.redirect, 'manual')
      if (!accepted || !new Headers(init?.headers).has('authorization'))
        return new Response('', { status: 401 })

      return Response.json({ data: [{ id: 'demo' }] })
    },
  )

  try {
    await assert.rejects(connect(event, 'team', input))
    assert.equal(connects, before)
    accepted = true
    await assert.rejects(connect(event, 'team', { ...input, label: input.value.apiKey }))
    assert.equal(connects, before)
    assert.equal(proof.mock.callCount(), 1)
    assert.equal((await connect(event, 'team', input)).runtimeId, runtimeId)
    assert.equal(connects, before + 1)
    assert.equal(proof.mock.callCount(), 3)
  } finally {
    connects = before
  }
})

test('a card the server took out is announced to the window and cannot be connected', async () => {
  const offer = engineChannels['agent:engineOffer']
  const connect = engineChannels['agent:engineConnect']
  const before = connects
  const setup = {
    card: 'impossibl' as const,
    label: 'Impossibl',
    value: {
      type: 'openai-chat' as const,
      baseUrl: 'https://api.impossibl.com/v1',
      models: ['fixture/model'],
      apiKey: 'fixture-key',
    },
  }

  capabilities = 1
  try {
    assert.deepEqual(await offer(event), { profiles })
    cardsOff = ['impossibl']
    assert.deepEqual(await offer(event), { profiles, cardsOff: ['impossibl'] })
    await assert.rejects(connect(event, 'team', setup))
    assert.equal(connects, before)
  } finally {
    cardsOff = []
    capabilities = 0
  }
})

test('managed setup respects a selected model and rejects a retired selection', async () => {
  const connect = engineChannels['agent:engineConnect']
  let models = ['default-model', 'second-model', 'third-model']
  let status = 200
  const paths: string[] = []
  const server = createServer((request, response) => {
    paths.push(`${request.method} ${request.url}`)
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ mexericaAi: { version: 1, models } }))
  })

  await new Promise<void>((ready) => server.listen(0, 'localhost', ready))
  const address = server.address()

  assert.ok(address && typeof address !== 'string')
  api = `http://localhost:${address.port}`
  capabilities = 1
  const base = { card: 'mexerica' as const, label: 'Managed' }
  const choice = { ...base, model: 'third-model' }

  try {
    await connect(event, 'team', choice)
    assert.equal(selected, 'third-model')

    await connect(event, 'team', base)
    assert.equal(selected, 'default-model')

    const before = connects

    models = ['default-model', 'second-model']
    await assert.rejects(connect(event, 'team', choice))
    status = 404
    await assert.rejects(connect(event, 'team', base))
    status = 403
    await assert.rejects(connect(event, 'team', choice))
    status = 503
    await assert.rejects(connect(event, 'team', base))
    assert.equal(connects, before)
    assert.deepEqual(paths, Array(6).fill('GET /mexerica-ai/capabilities'))
  } finally {
    await new Promise<void>((closed) => server.close(() => closed()))
    api = ''
    capabilities = 0
    connects = 0
  }
})

test('the previous server cannot opt in and manual, remote and free choices stay external', async () => {
  assert.equal(await engineChannels['agent:engineEnabled'](event), false)
  assert.equal(await engineChannels['agent:engineOffer'](event), null)
  assert.equal(await resolve(event, 'team', source), null)
  await assert.rejects(resolve({ ...event, senderFrame: null }, 'team', source))
  capabilities = 1
  assert.equal(await engineChannels['agent:engineEnabled'](event), true)
  assert.equal(await resolve(event, 'team', source, 'free'), null)
  assert.equal(await resolve(event, 'team', 'local_owner_other_opencode', 'mexerica-ai/demo'), null)
  assert.equal(await resolve(event, 'team', 'local_owner_mac_opencode'), null)
  assert.equal(connects, 0)
})

test('an unrelated connection with the same model cannot become an engine default', async () => {
  capabilities = 1
  protocol = 'azure'
  try {
    assert.equal(await resolve(event, 'team', source, 'nuphos-custom/demo'), null)
    assert.equal(connects, 0)
  } finally {
    protocol = 'openai-chat'
  }
})

test('an external program does not borrow a card on default selection, but an existing Bot can opt into Pi', async () => {
  capabilities = 1
  const before = connects

  assert.equal(await resolve(event, 'team', source, 'nuphos-custom/demo'), null)
  assert.equal(
    await resolve(event, 'team', 'local_owner_mac_opencode', 'mexerica-ai/managed'),
    null,
  )
  assert.equal(connects, before)
  const choice = { teamId: 'team', sessionId: 'bot', fromRuntimeId: source, runtimeId: 'embedded' }

  await engineChannels['agent:engineChange'](event, choice)
  assert.equal(selected, 'demo')
  assert.equal(sourceInstanceId, instanceId)
  assert.deepEqual(posts, [
    {
      method: 'POST',
      path: '/agent/bots/bot/engine',
      body: { teamId: 'team', fromRuntimeId: source, runtimeId },
    },
  ])
})

test('recovery does not switch a Pi connection to an external program', async () => {
  capabilities = 1
  const before = posts.length

  await assert.rejects(
    engineChannels['agent:engineChange'](event, {
      teamId: 'team',
      sessionId: 'bot',
      fromRuntimeId: runtimeId,
      runtimeId: source,
      recover: true,
    }),
  )
  assert.equal(posts.length, before)
})

test('a Pi connection never installs or moves to OpenCode', async () => {
  capabilities = 1
  const before = posts.length

  await assert.rejects(
    engineChannels['agent:engineChange'](event, {
      teamId: 'team',
      sessionId: 'bot',
      fromRuntimeId: runtimeId,
      runtimeId: 'external',
    }),
  )
  assert.equal(posts.length, before)
})
