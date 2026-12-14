import '../main/mexerica/engine/test-enabled.ts'

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mock, test } from 'node:test'

import { config, setup } from '../main/mexerica/engine/test-host.ts'

import type { ConnectAiLink } from '../../src/mexerica/connect-ai/links.ts'
import type { IpcMainInvokeEvent } from 'electron'
import type { TestContext } from 'node:test'

const { selectionCatalog } = await import('../main/mexerica/engine/catalog.ts')
const frame = { url: 'app://./index.html#/settings' }
const event = { senderFrame: frame, sender: { mainFrame: frame } } as unknown as IpcMainInvokeEvent
const previous: ConnectAiLink = { instanceId: randomUUID(), runtimeId: 'original', card: 'other' }

async function fixture(t: TestContext) {
  const fixtures = setup(t)
  const catalog = selectionCatalog({
    ...fixtures,
    identity: () => fixtures.identity,
    notify: mock.fn(),
  })
  const value = {
    baseUrl: config.baseUrl,
    models: [config.model],
    type: config.protocol,
    apiKey: 'fixture',
  }
  const row = await catalog.connect({ card: 'other', label: 'Demo', value }, config.model)
  const input = {
    teamId: 'team',
    sessionId: 'bot',
    fromRuntimeId: row.runtimeId,
    runtimeId: 'external',
  }

  return {
    ...fixtures,
    catalog,
    row,
    input,
    session: new AbortController(),
    elapsed: 0,
    switchOwner: false,
    readyAfter: 12_000,
    links: [previous],
    removed: [] as string[],
    offline: false,
    discarded: [] as string[],
    moved: [] as string[],
    agent: { instanceId: '', runtimeId: '' },
  }
}

let state: Awaited<ReturnType<typeof fixture>>

mock.module('node:timers/promises', {
  namedExports: {
    setTimeout: async (wait: number) => {
      state.elapsed += wait
    },
  },
})
mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../account-request.ts', {
  namedExports: { stillCurrent: () => state.session.signal.throwIfAborted() },
})
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({ userId: 'owner', signal: state.session.signal }),
    callJson: async (method: string, _path: string, body: { runtimeId: string }) => {
      if (method === 'GET')
        return { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] }
      state.moved.push(body.runtimeId)

      return body
    },
  },
})
mock.module('../atlas/boxes.ts', {
  namedExports: {
    createDeviceAgent: async () => {
      const instanceId = randomUUID()

      state.agent = { instanceId, runtimeId: `local_owner_device_opencode_${instanceId}` }

      return state.agent
    },
    removeDeviceAgent: async (_device: string, _team: string, id: string, offline: boolean) => {
      assert.equal(offline, true)
      state.removed.push(id)
      if (state.offline) throw new Error('Offline')
    },
  },
})
mock.module('../atlas/runtime-instances.ts', {
  namedExports: {
    listRuntimeInstances: async () => {
      if (state.switchOwner) {
        state.session.abort()
        state.catalog.reset()
        state.identity.owner = 'another'
      }
      const local = { ownerUserId: 'owner', deviceId: 'device', online: true, signedIn: true }
      const { instanceId, runtimeId } = state.agent
      const sourceInstanceId = state.catalog.current()?.profiles[0].sourceInstanceId

      return [
        {
          id: state.row.runtimeId,
          provider: 'mexerica-engine',
          local: { ...local, engine: { origin: 'embedded', sourceInstanceId } },
        },
        {
          id: runtimeId,
          provider: 'opencode',
          status: 'active',
          local: { ...local, instanceId, signedIn: state.elapsed >= state.readyAfter },
        },
      ]
    },
  },
})
mock.module('../main/device-identity.ts', {
  namedExports: { readDeviceIdentity: () => ({ deviceId: 'device' }) },
})
mock.module('../main/local-runtime/index.ts', {
  namedExports: {
    engineIssue: undefined,
    engineCatalog: {
      current: () => state.catalog.current(),
      share: (...args: Parameters<typeof state.catalog.share>) => state.catalog.share(...args),
    },
    commitLocalAgent: assert.fail,
    discardLocalAgent: async (id: string) => state.discarded.push(id),
    getLocalRuntimeState: assert.fail,
    setLocalCustomProvider: async (_provider: string, _settings: unknown, id: string) =>
      assert.equal(id, state.agent.instanceId),
  },
})
mock.module('./connect-ai.ts', {
  namedExports: {
    readLinks: () => state.links,
    writeLinks: (rows: ConnectAiLink[]) => {
      state.links = rows
    },
  },
})
const { engineChannels } = await import('./engine-choice.ts')
const change = () => engineChannels['agent:engineChange'](event, state.input)

test('a slow first setup finishes before the selected Bot moves', async (t) => {
  state = await fixture(t)
  await change()
  assert.ok(state.elapsed >= state.readyAfter)
  assert.deepEqual(state.moved, [state.agent.runtimeId])
  assert.deepEqual(state.removed, [])
  assert.deepEqual(state.discarded, [])
  assert.deepEqual(state.links, [previous, { ...state.agent, card: 'other' }])
  assert.equal((await state.catalog.refresh()).profiles[0].sourceInstanceId, state.agent.instanceId)
})

async function checkRolledBack() {
  assert.deepEqual(state.removed, [state.agent.instanceId])
  assert.deepEqual(state.moved, [])
  assert.deepEqual(state.links, [previous])
  assert.deepEqual(state.catalog.current()?.profiles, [state.row])
  assert.deepEqual((await state.catalog.refresh()).profiles, [state.row])
}

test('an unfinished setup leaves the Bot on its original connection and allows another attempt', async (t) => {
  state = await fixture(t)
  state.readyAfter = Infinity
  await assert.rejects(change(), /OpenCode setup failed/u)
  await checkRolledBack()
  state.readyAfter = 0
  await change()
  assert.deepEqual(state.moved, [state.agent.runtimeId])
})

test('a failed catalog write removes only the newly added profile and card', async (t) => {
  state = await fixture(t)
  state.keys.set = async () => {
    throw new Error('Write failed')
  }
  await assert.rejects(change(), /OpenCode setup failed/u)
  await checkRolledBack()
})

test('switching accounts discards a late setup response without editing the next account', async (t) => {
  state = await fixture(t)
  state.switchOwner = true
  await assert.rejects(change())
  assert.deepEqual(state.removed, [])
  assert.deepEqual(state.discarded, [])
  assert.deepEqual(state.moved, [])
  assert.deepEqual(state.links, [previous])
  assert.equal(state.catalog.current(), undefined)
  state.identity.owner = 'owner'
  assert.deepEqual((await state.catalog.refresh()).profiles, [state.row])
})

test('when the server is unreachable the failed installation is removed locally', async (t) => {
  state = await fixture(t)
  state.offline = true
  state.readyAfter = Infinity
  await assert.rejects(change(), /OpenCode setup failed/u)
  await checkRolledBack()
  assert.deepEqual(state.discarded, [state.agent.instanceId])
})
