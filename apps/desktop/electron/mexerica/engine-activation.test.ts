import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import {
  MEXERICA_ENGINE_ENABLED,
  MEXERICA_ENGINE_VPS_ENABLED,
} from '../../src/mexerica/availability.ts'
import { acceptEngineOffer, engineActive } from '../main/mexerica/engine/activation.ts'

import type { IpcMainInvokeEvent } from 'electron'

const features = { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] }
let server: typeof features | Record<string, never> | null = null
const signal = new AbortController().signal
const frame = { url: 'app://./index.html' }
const event = { sender: { mainFrame: frame }, senderFrame: frame } as unknown as IpcMainInvokeEvent
const source = 'local_owner_device_opencode'
const catalog = { build: 'test', profiles: [] }

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../account-request.ts', { namedExports: { stillCurrent() {} } })
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({ signal, userId: 'owner' }),
    callJson: async (method: string, path: string) => {
      assert.equal(method, 'GET')
      assert.equal(path, '/agent/bots/capabilities')

      return server
    },
  },
})
mock.module('../atlas/boxes.ts', {
  namedExports: { createDeviceAgent: assert.fail, removeDeviceAgent: assert.fail },
})
mock.module('../atlas/runtime-instances.ts', {
  namedExports: { listRuntimeInstances: assert.fail },
})
mock.module('../main/device-identity.ts', { namedExports: { readDeviceIdentity: assert.fail } })
mock.module('./connect-ai.ts', {
  namedExports: { readLinks: assert.fail, writeLinks: assert.fail },
})
mock.module('../main/local-runtime/index.ts', {
  namedExports: {
    engineCatalog: {
      refresh: assert.fail,
      current: () => {
        assert.ok(engineActive(signal))

        return catalog
      },
      connect: assert.fail,
      remove: assert.fail,
    },
    engineIssue: 'unsupported-linux',
    getLocalRuntimeState: assert.fail,
    setLocalCustomProvider: assert.fail,
    commitLocalAgent: assert.fail,
    discardLocalAgent: assert.fail,
  },
})
const { engineChannels } = await import('./engine-choice.ts')

test('the default Desktop accepts a supported server only for the current session', async () => {
  assert.equal(MEXERICA_ENGINE_ENABLED, true)
  assert.equal(MEXERICA_ENGINE_VPS_ENABLED, false)
  server = features
  assert.equal(await engineChannels['agent:engineEnabled'](event), true)
  assert.equal(engineActive(signal), true)
  assert.equal(engineActive(new AbortController().signal), false)
  assert.equal(acceptEngineOffer(AbortSignal.abort(), features), false)
  assert.deepEqual(await engineChannels['agent:engineOffer'](event), catalog)

  server = {}
  assert.equal(await engineChannels['agent:engineEnabled'](event), false)
  assert.equal(engineActive(signal), false)
})

test('the default Desktop refuses embedded operations when a server does not advertise Engine', async () => {
  server = null
  assert.equal(await engineChannels['agent:engineEnabled'](event), false)
  assert.equal(await engineChannels['agent:engineOffer'](event), null)
  assert.equal(
    await engineChannels['agent:engineDefault'](event, 'team', source, 'mexerica-ai/model'),
    null,
  )
  await assert.rejects(
    engineChannels['agent:engineConnect'](event, 'team', { card: 'mexerica', label: 'test' }),
  )
  await assert.rejects(engineChannels['agent:engineRemove'](event, 'existing'))
  await assert.rejects(
    engineChannels['agent:engineChange'](event, {
      teamId: 'team',
      sessionId: 'bot',
      fromRuntimeId: source,
      runtimeId: 'embedded',
    }),
  )
})
