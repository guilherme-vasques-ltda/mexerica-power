import '../main/mexerica/engine/test-enabled.ts'

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const KEY = 'fictional-key'
const ENGINE = 'local_owner_mac_mexerica-engine_engine-1'
const PI = 'local_owner_mac_pi'
const userData = mkdtempSync(path.join(tmpdir(), 'pi-channels-'))
const event = {} as IpcMainInvokeEvent
const request = { teamId: 'team', sessionId: 'bot' }
const own = {
  to: 'pi',
  fromRuntimeId: ENGINE,
  runtimeId: PI,
  ownKey: true,
  ready: false,
  models: ['second'],
}

class AtlasHttpError extends Error {
  code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

const state = {
  offer: null as object | null,
  refusals: [] as string[],
  calls: [] as { method: string; route: string; body: unknown }[],
  adopted: 0,
  refreshed: 0,
  copied: [] as string[],
  window: true,
  available: true,
  on: true,
}

afterEach(() => {
  Object.assign(state, {
    offer: null,
    refusals: [],
    calls: [],
    adopted: 0,
    refreshed: 0,
    copied: [],
    window: true,
    available: true,
    on: true,
  })
  rmSync(path.join(userData, 'local-runtime'), { recursive: true, force: true })
})

mock.module('electron', { namedExports: { app: { getPath: () => userData } } })
mock.module('node:timers/promises', { namedExports: { setTimeout: async () => {} } })
mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ userId: 'owner', signal: new AbortController().signal }),
    stillCurrent: () => {},
  },
})
mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    callJson: async (method: string, route: string, body: unknown) => {
      state.calls.push({ method, route, body })
      if (method === 'GET') return { move: state.offer }
      const refusal = state.refusals.shift()

      if (refusal) throw new AtlasHttpError(refusal)

      return { runtimeId: PI }
    },
  },
})
mock.module('../main/device-identity.ts', {
  namedExports: { readDeviceIdentity: () => ({ deviceId: 'mac' }) },
})
mock.module('../main/local-runtime/index.ts', {
  namedExports: {
    adoptLocalAgent: async () => {
      state.adopted++
    },
    restartOwnAgents: async () => {},
    piSwitch: { on: () => state.on },
    getLocalRuntimeState: () => ({
      userId: 'owner',
      agents: { pi: { available: state.available, online: true, cli: { installed: true } } },
    }),
    engineCatalog: {
      refresh: async () => {
        state.refreshed++
      },
      copyable: async (id: string) => {
        state.copied.push(id)

        return {
          label: 'Acme',
          protocol: 'openai-chat',
          baseUrl: 'http://127.0.0.1:9/v1',
          key: KEY,
          models: ['first'],
          available: ['first', 'second'],
        }
      },
    },
  },
})
mock.module('./app-window.ts', { namedExports: { appWindow: () => state.window } })

const { piConnectionChannels: channels } = await import('./pi-connections.ts')
const posts = () => state.calls.filter(({ method }) => method === 'POST')
const auth = () =>
  JSON.parse(
    readFileSync(
      path.join(userData, 'local-runtime/users/owner/pi-home/.pi/agent/auth.json'),
      'utf8',
    ),
  )

test('the window learns that the search confirmed in the chat stays behind', async () => {
  state.offer = { ...own, publicSearch: true }
  assert.deepEqual(await channels['agent:engineMove'](event, request), {
    to: 'pi',
    ready: true,
    ownKey: true,
    publicSearch: true,
  })
})

test('moving copies the key once on this computer and sends the server only the two addresses', async () => {
  state.offer = own
  state.refusals = ['engine_key_not_in_pi', 'model_not_offered']
  const shown = await channels['agent:engineMove'](event, request)

  assert.deepEqual(shown, { to: 'pi', ready: true, ownKey: true })
  const moved = await channels['agent:engineMoveStart'](event, { ...request, to: 'pi' })

  assert.deepEqual(moved, { runtimeId: PI })
  assert.equal(posts().length, 3)
  for (const { body } of posts())
    assert.deepEqual(body, { teamId: 'team', fromRuntimeId: ENGINE, runtimeId: PI })
  assert.deepEqual(state.copied, ['engine-1'])
  assert.deepEqual(
    Object.values<{ key: string }>(auth()).map(({ key }) => key),
    [KEY],
  )
  assert.equal(state.adopted, 1)
  assert.equal(state.refreshed, 1)
  await channels['agent:engineMoveStart'](event, { ...request, to: 'pi' })
  assert.equal(Object.keys(auth()).length, 1)
  assert.equal(state.adopted, 1)
  assert.equal(JSON.stringify([state.calls, shown, moved]).includes(KEY), false)
})

test('the window learns that a return stopped halfway', async () => {
  const unfinished = { to: 'engine', fromRuntimeId: PI, runtimeId: ENGINE, ready: true }

  state.offer = { ...unfinished, unfinished: true }
  assert.deepEqual(await channels['agent:engineMove'](event, request), {
    to: 'engine',
    ready: true,
    unfinished: true,
  })
})

test('the way back copies nothing, and a busy Agent is not asked again', async () => {
  state.offer = { to: 'engine', fromRuntimeId: PI, runtimeId: ENGINE, ready: true }
  await channels['agent:engineMoveStart'](event, { ...request, to: 'engine' })
  assert.deepEqual(state.copied, [])
  assert.deepEqual(posts()[0]?.body, { teamId: 'team', fromRuntimeId: PI, runtimeId: ENGINE })
  state.offer = own
  state.refusals = ['conversation_busy']
  await assert.rejects(channels['agent:engineMoveStart'](event, { ...request, to: 'pi' }), {
    code: 'conversation_busy',
  })
  assert.equal(posts().length, 2)
})

test('a key on another computer, a changed offer and another window are refused', async () => {
  state.offer = { ...own, fromRuntimeId: 'local_owner_server_mexerica-engine_engine-1' }
  assert.equal(await channels['agent:engineMove'](event, request), null)
  state.offer = own
  state.available = false
  assert.equal(await channels['agent:engineMove'](event, request), null)
  state.available = true
  await assert.rejects(channels['agent:engineMoveStart'](event, { ...request, to: 'engine' }))
  await assert.rejects(
    channels['agent:engineMoveStart'](event, { ...request, sessionId: '../x', to: 'pi' }),
  )
  state.window = false
  await assert.rejects(channels['agent:engineMove'](event, request))
  assert.equal(posts().length, 0)
  assert.deepEqual(state.copied, [])
})

test('until the server turns Pi on, no key goes to it', async () => {
  state.on = false
  assert.deepEqual(await channels['agent:piConnections'](event), {
    runtimeId: null,
    connections: [],
  })
  await assert.rejects(
    channels['agent:piConnect'](event, { card: 'openai', label: 'OpenAI', value: {} } as never),
    /cannot take this connection/u,
  )
})
