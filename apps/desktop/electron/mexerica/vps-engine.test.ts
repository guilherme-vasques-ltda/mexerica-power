import '../main/mexerica/engine/test-enabled.ts'

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const frame = { url: 'app://./index.html#/settings' }
const event = { senderFrame: frame, sender: { mainFrame: frame } } as unknown as IpcMainInvokeEvent
const entry = () => ({
  provider: 'mexerica-engine',
  local: { ownerUserId: 'owner', online: true, signedIn: true },
})
let capabilities = 0

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({ userId: 'owner', signal: new AbortController().signal }),
    callJson: async () => ({
      mexericaEngine: capabilities,
      mexericaEnginePlatforms: [process.platform],
    }),
  },
})
mock.module('../atlas/boxes.ts', {
  namedExports: { createDeviceAgent: assert.fail, removeDeviceAgent: assert.fail },
})
mock.module('../main/device-identity.ts', {
  namedExports: { readDeviceIdentity: () => ({ deviceId: 'mac' }) },
})
mock.module('./connect-ai.ts', {
  namedExports: { readLinks: assert.fail, writeLinks: assert.fail },
})

test('the VPS lookup works without an installed Desktop engine and rechecks the signed-in session', async () => {
  const instance = 'engine-' + randomUUID()
  const profile = {
    ...entry(),
    id: 'local_owner_server_mexerica-engine_' + instance,
    status: 'active',
    kind: 'local',
    local: {
      ...entry().local,
      instanceId: instance,
      deviceId: 'server',
      engine: { origin: 'embedded', model: 'chosen', kind: 'managed', vps: true },
    },
  }

  mock.module('../main/local-runtime/index.ts', {
    namedExports: {
      engineCatalog: undefined,
      engineIssue: undefined,
      commitLocalAgent: assert.fail,
      discardLocalAgent: assert.fail,
      getLocalRuntimeState: assert.fail,
      setLocalCustomProvider: assert.fail,
    },
  })
  let current = true
  let lookups = 0

  mock.module('../account-request.ts', {
    namedExports: {
      stillCurrent: () => {
        if (!current) throw new Error('Account changed')
      },
    },
  })
  mock.module('../atlas/runtime-instances.ts', {
    namedExports: {
      listRuntimeInstances: async () => {
        if (++lookups === 3) current = false

        return [profile]
      },
    },
  })
  const { engineChannels: channels } = await import('./engine-choice.ts')
  const resolveVps = channels['agent:engineDefault']

  capabilities = 0
  assert.equal(await resolveVps(event, 'team', profile.id, 'chosen'), null)
  capabilities = 1
  assert.equal((await resolveVps(event, 'team', profile.id, 'chosen'))?.id, profile.id)
  await assert.rejects(resolveVps(event, 'team', profile.id, 'other'))
  await assert.rejects(resolveVps(event, 'team', profile.id, 'chosen'), /Account changed/u)
})
