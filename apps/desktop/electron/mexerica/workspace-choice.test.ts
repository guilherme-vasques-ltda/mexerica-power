import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mock, test } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

const parent = { isDestroyed: () => false }
const sender = { isDestroyed: () => false }
const event = { sender } as unknown as IpcMainInvokeEvent
const folder = randomUUID()
const target = { runtimeId: 'selected', sessionId: 'bot', teamId: 'team' }
const input = { ...target, action: 'select', version: 2 } as const
const trace: string[] = []
let support = 0
let approved = false
let valid = true
let selected = true
const account = new AbortController()

mock.module('electron', { namedExports: { BrowserWindow: { fromWebContents: () => parent } } })
mock.module('./app-window.ts', { namedExports: { appWindow: () => (valid ? sender : null) } })
mock.module('../main/mexerica/engine/workspace-test-build.ts', {
  namedExports: { workspaceTestBuild: true, terminalTestBuild: false, resourceTestBuild: false },
})
mock.module('../main/mexerica/engine/bindings.ts', {
  namedExports: { unavailable: () => new Error('refused') },
})
mock.module('../account-request.ts', {
  namedExports: { stillCurrent: () => account.signal.throwIfAborted() },
})
mock.module('../main/dialogs.ts', {
  namedExports: {
    pickPaths: () => {
      trace.push('pick')

      return selected ? ['/local/test-folder'] : []
    },
  },
})
mock.module('../app-dialog.ts', {
  namedExports: {
    showAppDialog: () => {
      trace.push('ask')

      return approved
    },
  },
})
mock.module('../main/local-runtime/index.ts', {
  namedExports: {
    engineCatalog: { current: () => ({ profiles: [{ ...target, ready: true }] }) },
    workspaceTrial: {
      prepare: () => ({
        folder,
        commit: (response: unknown) => {
          assert.deepEqual(response, { folder, version: support })
          trace.push('commit')
        },
      }),
      clear: () => trace.push('clear'),
    },
  },
})
mock.module('../agent/http.ts', {
  namedExports: {
    agentAccount: () => ({ signal: account.signal }),
    callJson: async (verb: string, route: string, body: unknown) => {
      if (verb === 'GET') return { mexericaEngineWorkspace: support }
      assert.equal(route, '/agent/bots/bot/engine/workspace')
      const value = body as { folder: string | null; version: number }

      assert.deepEqual(value, {
        teamId: 'team',
        runtimeId: 'selected',
        version: support,
        folder: value.folder,
      })
      assert.ok(value.folder === null || value.folder === folder)
      trace.push('save')

      return { folder: value.folder, version: value.version }
    },
  },
})

const { workspaceChannels } = await import('./workspace-choice.ts')
const choose = workspaceChannels['agent:engineWorkspace']

test('workspace selection requires the app, a supported version, a native pick and consent', async () => {
  valid = false
  await assert.rejects(choose(event, input))
  valid = true
  await assert.rejects(choose(event, input))
  support = 1
  await assert.rejects(choose(event, input))
  const injected = { ...input, version: 1, path: '/injected' } as const

  await assert.rejects(choose(event, injected))
  assert.deepEqual(trace, [])
  selected = false
  assert.equal(await choose(event, { ...input, version: 1 }), false)
  selected = true
  assert.equal(await choose(event, { ...input, version: 1 }), false)
  assert.deepEqual(trace.splice(0), ['pick', 'pick', 'ask'])
  approved = true
  assert.equal(await choose(event, { ...input, version: 1 }), true)
  assert.deepEqual(trace.splice(0), ['pick', 'ask', 'save', 'commit'])
  support = 2
  assert.equal(await choose(event, input), true)
  assert.deepEqual(trace.splice(0), ['pick', 'ask', 'save', 'commit'])
  assert.equal(await choose(event, { ...input, action: 'disconnect' }), true)
  assert.deepEqual(trace.splice(0), ['clear', 'save'])
  support = 3
  await assert.rejects(choose(event, { ...input, version: 4 }))
  await assert.rejects(choose(event, { ...input, version: 5 }))
  assert.deepEqual(trace, [])
  account.abort()
  await assert.rejects(choose(event, input))
  assert.deepEqual(trace, [])
})
