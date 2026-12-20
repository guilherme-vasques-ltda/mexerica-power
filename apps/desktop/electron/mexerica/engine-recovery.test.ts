import '../main/mexerica/engine/test-enabled.ts'

import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const frame = { url: 'app://./index.html' }
const event = { senderFrame: frame, sender: { mainFrame: frame } } as unknown as IpcMainInvokeEvent
const choice = {
  teamId: 'team',
  sessionId: 'bot',
  runtimeId: 'local_owner_mac_opencode',
  fromRuntimeId: 'local_owner_mac_mexerica-engine_engine-previous',
  recover: true as const,
}
let supported = true
const posts: unknown[] = []

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => ({}) } } })
mock.module('../account-request.ts', { namedExports: { stillCurrent: () => {} } })
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: async () => ({ userId: 'owner', signal: new AbortController().signal }),
    callJson: async (method: string, path: string, body: unknown) => {
      if (method === 'GET')
        return supported ? { mexericaEngine: 1, mexericaEnginePlatforms: [process.platform] } : {}
      posts.push({ path, body })

      return { runtimeId: choice.runtimeId }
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
const runtime = {
  engineCatalog: undefined,
  getLocalRuntimeState: assert.fail,
  setLocalCustomProvider: assert.fail,
  commitLocalAgent: assert.fail,
  discardLocalAgent: assert.fail,
}
const unsupported = mock.module('../main/local-runtime/index.ts', {
  namedExports: { ...runtime, engineIssue: 'unsupported-linux' },
})

mock.module('./connect-ai.ts', {
  namedExports: { readLinks: assert.fail, writeLinks: assert.fail },
})

const { engineChannels } = await import('./engine-choice.ts')

test('a computer without the package can only ask a capable server to recover to another embedded profile', async () => {
  const change = engineChannels['agent:engineChange']

  await assert.rejects(change(event, { ...choice, recover: undefined }))
  supported = false
  await assert.rejects(change(event, choice))
  supported = true
  await assert.rejects(change(event, choice), /Connect a compatible provider/)
  assert.deepEqual(posts, [])
  const runtimeId = 'local_owner_mac_mexerica-engine_engine-replacement'

  await change(event, { ...choice, runtimeId })
  assert.deepEqual(posts, [
    {
      path: '/agent/bots/bot/engine',
      body: {
        teamId: 'team',
        fromRuntimeId: choice.fromRuntimeId,
        runtimeId,
        recover: true,
      },
    },
  ])
})

test('an incompatible host gives the connection screen a specific reason without installing another runtime', async () => {
  assert.equal(await engineChannels['agent:engineOffer'](event), 'unsupported-linux')
  await assert.rejects(engineChannels['agent:engineOffer']({ ...event, senderFrame: null }))
  await assert.rejects(
    engineChannels['agent:engineConnect'](event, 'team', { card: 'mexerica', label: 'Example' }),
  )
})

test('an unpackaged development window does not advertise an embedded connection', async (t) => {
  unsupported.restore()
  t.mock.module('../main/local-runtime/index.ts', {
    namedExports: { ...runtime, engineIssue: undefined },
  })
  const source = new URL('./engine-choice.ts?unpackaged', import.meta.url)
  const { engineChannels: dev } = (await import(source.href)) as {
    engineChannels: typeof engineChannels
  }
  const devFrame = { url: 'http://localhost/' }
  const devWindow = {
    senderFrame: devFrame,
    sender: { mainFrame: devFrame },
  } as unknown as IpcMainInvokeEvent

  assert.equal(await dev['agent:engineOffer'](devWindow), null)
})
