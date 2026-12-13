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
      if (method === 'GET') return supported ? { mexericaEngine: 1 } : {}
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
mock.module('../main/local-runtime/index.ts', {
  namedExports: {
    engineCatalog: undefined,
    getLocalRuntimeState: assert.fail,
    setLocalCustomProvider: assert.fail,
    commitLocalAgent: assert.fail,
    discardLocalAgent: assert.fail,
  },
})
mock.module('./connect-ai.ts', {
  namedExports: { readLinks: assert.fail, writeLinks: assert.fail },
})

const { engineChannels } = await import('./engine-choice.ts')

test('a computer without the package can ask a capable server to recover to its OpenCode', async () => {
  const change = engineChannels['agent:engineChange']

  await assert.rejects(change(event, { ...choice, recover: undefined }))
  supported = false
  await assert.rejects(change(event, choice))
  supported = true
  assert.deepEqual(await change(event, choice), { runtimeId: choice.runtimeId })
  assert.deepEqual(posts, [
    {
      path: '/agent/bots/bot/engine',
      body: {
        teamId: 'team',
        fromRuntimeId: choice.fromRuntimeId,
        runtimeId: choice.runtimeId,
        recover: true,
      },
    },
  ])
})
