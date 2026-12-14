import '../main/mexerica/engine/test-enabled.ts'

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mock, test } from 'node:test'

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
let polls = 0
let committed = false
let installing = false
let api = ''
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
  discardLocalAgent: assert.fail,
  commitLocalAgent: async (id: string) => {
    assert.equal(id, instanceId)
    committed = true
  },
  engineIssue: undefined,
  engineCatalog: {
    current: () => ({ profiles: installing ? [{ runtimeId, instanceId: 'engine-one' }] : [] }),
    share: async (
      id: string,
      create: (row: { label: string; card: string }) => Promise<string>,
      confirm: (id: string) => Promise<void>,
    ) => {
      assert.equal(id, 'engine-one')
      sourceInstanceId = await create({ label: 'Demo', card: 'mexerica' })
      await confirm(sourceInstanceId)

      return sourceInstanceId
    },
    connect: (_setup: unknown, model: string, id: string) => {
      connects++
      selected = model
      sourceInstanceId = id

      return Promise.resolve({ runtimeId })
    },
  },
  getLocalRuntimeState: () => ({
    instanceProviders: { [instanceId]: { type: protocol, name: 'Saved', models: ['demo'] } },
  }),
  setLocalCustomProvider: assert.fail,
}

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../account-request.ts', { namedExports: { stillCurrent: () => {} } })
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({
      api,
      token: 'fixture',
      userId: 'owner',
      signal: new AbortController().signal,
    }),
    callJson: async (method: string, path: string, body: unknown) => {
      if (method === 'GET') {
        assert.equal(path, '/agent/bots/capabilities')

        return capabilities === 1
          ? { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] }
          : { roleAvatars: true }
      }
      posts.push({ method, path, body })

      return { runtimeId }
    },
  },
})
mock.module('../atlas/boxes.ts', {
  namedExports: {
    createDeviceAgent: async () => {
      assert.ok(installing)

      return { instanceId, runtimeId: source }
    },
    removeDeviceAgent: assert.fail,
  },
})
mock.module('../atlas/runtime-instances.ts', {
  namedExports: {
    listRuntimeInstances: async () =>
      installing
        ? [
            entry(),
            {
              id: source,
              provider: 'opencode',
              status: 'active',
              local: {
                ownerUserId: 'owner',
                deviceId: 'mac',
                instanceId,
                online: true,
                signedIn: ++polls > 1,
              },
            },
          ]
        : [entry()],
  },
})
mock.module('../main/device-identity.ts', {
  namedExports: { readDeviceIdentity: () => ({ deviceId: 'mac' }) },
})
mock.module('../main/local-runtime/index.ts', { namedExports: declared })
mock.module('./connect-ai.ts', {
  namedExports: { readLinks: () => [linked], writeLinks: assert.fail },
})

const { engineChannels } = await import('./engine-choice.ts')
const { engineActive, acceptEngineOffer } = await import('../main/mexerica/engine/activation.ts')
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

test('card and managed defaults use the exact selection and only explicit acceptance moves a Bot', async () => {
  capabilities = 1
  assert.equal((await resolve(event, 'team', source, 'nuphos-custom/demo'))?.id, runtimeId)
  assert.equal(selected, 'demo')
  assert.equal(sourceInstanceId, instanceId)
  assert.equal(
    (await resolve(event, 'team', 'local_owner_mac_opencode', 'mexerica-ai/managed'))?.id,
    runtimeId,
  )
  assert.equal(selected, 'managed')
  assert.equal(sourceInstanceId, 'default')
  assert.deepEqual(posts, [])
  const choice = { teamId: 'team', sessionId: 'bot', fromRuntimeId: source, runtimeId: 'embedded' }

  await engineChannels['agent:engineChange'](event, choice)
  assert.deepEqual(posts, [
    {
      method: 'POST',
      path: '/agent/bots/bot/engine',
      body: { teamId: 'team', fromRuntimeId: source, runtimeId },
    },
  ])
})

test('recovery requests explicitly name a live destination and never install a fallback', async () => {
  capabilities = 1
  const body = {
    teamId: 'team',
    fromRuntimeId: runtimeId,
    runtimeId: source,
    recover: true as const,
  }
  const move = { ...body, sessionId: 'bot' }
  const before = posts.length

  await engineChannels['agent:engineChange'](event, move)
  assert.deepEqual(posts.slice(before), [{ method: 'POST', path: '/agent/bots/bot/engine', body }])
  await assert.rejects(
    engineChannels['agent:engineChange'](event, { ...move, runtimeId: 'external' }),
  )
  assert.equal(posts.length, before + 1)
})

test('first-time OpenCode setup waits for both profiles before asking the server to move', async () => {
  capabilities = 1
  installing = true
  const before = posts.length

  try {
    await engineChannels['agent:engineChange'](event, {
      teamId: 'team',
      sessionId: 'bot',
      fromRuntimeId: runtimeId,
      runtimeId: 'external',
    })
    assert.equal(committed, true)
    assert.equal(polls, 2)
    assert.deepEqual(posts.slice(before), [
      {
        method: 'POST',
        path: '/agent/bots/bot/engine',
        body: { teamId: 'team', fromRuntimeId: runtimeId, runtimeId: source },
      },
    ])
  } finally {
    installing = false
  }
})
