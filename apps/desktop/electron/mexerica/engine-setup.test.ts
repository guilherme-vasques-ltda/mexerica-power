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
    switchOwner: false,
    links: [previous],
    offline: false,
    moved: [] as string[],
    operations: [] as string[],
  }
}

let state: Awaited<ReturnType<typeof fixture>>

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../account-request.ts', {
  namedExports: { stillCurrent: () => state.session.signal.throwIfAborted() },
})
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({ userId: 'owner', signal: state.session.signal }),
    callJson: async (method: string, _path: string, body: { runtimeId: string }) => {
      if (method === 'GET') {
        if (state.offline) throw new Error('Offline')
        if (state.switchOwner) {
          state.session.abort()
          state.catalog.reset()
          state.identity.owner = 'another'
        }

        return { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] }
      }
      state.moved.push(body.runtimeId)

      return body
    },
  },
})
mock.module('../atlas/boxes.ts', {
  namedExports: {
    createDeviceAgent: () => state.operations.push('create'),
    removeDeviceAgent: () => state.operations.push('remove'),
  },
})
mock.module('../atlas/runtime-instances.ts', {
  namedExports: {
    listRuntimeInstances: () => state.operations.push('list'),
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
      share: () => state.operations.push('share'),
    },
    commitLocalAgent: () => state.operations.push('commit'),
    discardLocalAgent: () => state.operations.push('discard'),
    getLocalRuntimeState: assert.fail,
    setLocalCustomProvider: () => state.operations.push('copy-key'),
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

test('a capable server never causes an external install for an embedded profile', async (t) => {
  state = await fixture(t)
  await assert.rejects(change(), /Connect a compatible provider/)
  await checkUnchanged()
})

async function checkUnchanged() {
  assert.deepEqual(state.operations, [])
  assert.deepEqual(state.moved, [])
  assert.deepEqual(state.links, [previous])
  assert.deepEqual(state.catalog.current()?.profiles, [state.row])
  assert.deepEqual((await state.catalog.refresh()).profiles, [state.row])
}

test('an existing OpenCode runtime cannot become a replacement for a connected Pi profile', async (t) => {
  state = await fixture(t)
  state.input.runtimeId = 'local_owner_device_opencode_existing'
  await assert.rejects(change(), /Connect a compatible provider/)
  await checkUnchanged()
})

test('refusing external setup never writes to the secure store or local catalog', async (t) => {
  state = await fixture(t)
  let writes = 0

  state.keys.set = async () => {
    writes++
  }
  await assert.rejects(change(), /Connect a compatible provider/)
  assert.equal(writes, 0)
  await checkUnchanged()
})

test('switching accounts discards a late setup response without editing the next account', async (t) => {
  state = await fixture(t)
  state.switchOwner = true
  await assert.rejects(change(), { name: 'AbortError' })
  assert.deepEqual(state.operations, [])
  assert.deepEqual(state.moved, [])
  assert.deepEqual(state.links, [previous])
  assert.equal(state.catalog.current(), undefined)
  state.identity.owner = 'owner'
  assert.deepEqual((await state.catalog.refresh()).profiles, [state.row])
})

test('an unreachable server leaves the embedded profile and OpenCode links intact', async (t) => {
  state = await fixture(t)
  state.offline = true
  await assert.rejects(change(), /Connect a compatible provider/)
  await checkUnchanged()
})
