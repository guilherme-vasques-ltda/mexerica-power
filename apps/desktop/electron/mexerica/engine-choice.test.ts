import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const instanceId = randomUUID()
const source = `local_owner_mac_opencode_${instanceId}`
const runtimeId = `local_owner_mac_mexerica-engine_engine-${randomUUID()}`
const frame = { url: 'app://./index.html#/settings' }
const event = { senderFrame: frame, sender: { mainFrame: frame } } as unknown as IpcMainInvokeEvent
let capabilities = 0
let connects = 0
let selected = ''
let sourceInstanceId = ''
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
  engineCatalog: {
    current: () => ({ profiles: [] }),
    connect: (_setup: unknown, model: string, id: string) => {
      connects++
      selected = model
      sourceInstanceId = id

      return Promise.resolve({ runtimeId })
    },
  },
  getLocalRuntimeState: () => ({
    instanceProviders: { [instanceId]: { name: 'Saved', models: ['demo'] } },
  }),
  setLocalCustomProvider: assert.fail,
}

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../account-request.ts', { namedExports: { stillCurrent: () => {} } })
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({ userId: 'owner', signal: new AbortController().signal }),
    callJson: async (method: string, path: string, body: unknown) => {
      if (method === 'GET') {
        assert.equal(path, '/agent/bots/capabilities')

        return capabilities === 1 ? { mexericaEngine: 1 } : { roleAvatars: true }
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
const resolve = engineChannels['agent:engineDefault']

test('the previous server cannot opt in and manual, remote and free choices stay external', async () => {
  assert.equal(await engineChannels['agent:engineOffer'](event), null)
  assert.equal(await resolve(event, 'team', source), null)
  await assert.rejects(resolve({ ...event, senderFrame: null }, 'team', source))
  capabilities = 1
  assert.equal(await resolve(event, 'team', source, 'free'), null)
  assert.equal(await resolve(event, 'team', 'local_owner_other_opencode', 'mexerica-ai/demo'), null)
  assert.equal(await resolve(event, 'team', 'local_owner_mac_opencode'), null)
  assert.equal(connects, 0)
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
