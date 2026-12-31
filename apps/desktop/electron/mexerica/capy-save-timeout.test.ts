import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

const limits: [string, unknown][] = []
const window = {}
let channel: typeof import('./bot-bridge.ts').botBridgeChannels

before(async () => {
  mock.module('electron', { namedExports: { BrowserWindow: {} } })
  mock.module('../main/open-external.ts', { namedExports: { openExternal: async () => {} } })
  mock.module('./app-window.ts', { namedExports: { appWindow: () => window } })
  mock.module('../agent/http.ts', {
    namedExports: {
      agentAccount: async () => ({ userId: 'ana', epoch: 1 }),
      callJson: async (_method: string, _path: string, body: { kind: string }, limit: number) => {
        limits.push([body.kind, limit])

        return {}
      },
    },
  })
  channel = (await import('./bot-bridge.ts')).botBridgeChannels
})

test('saving a file waits longer than the other bridge calls', async () => {
  const target = { revision: 'a'.repeat(64), captain: 'jam_example', projectId: 'orchard' }
  const scope = { epoch: 1, userId: 'ana' }
  const call = (op: object) => channel['mexerica:botBridge']({} as never, '0'.repeat(24), op, scope)

  await call({
    kind: 'capy-save-file',
    ...target,
    message: 'msg_1',
    file: 'file_1',
    folder: '',
    expected: { name: 'Report.pdf', size: 1 },
  })
  await call({ kind: 'capy-history', ...target })
  assert.deepEqual(limits, [
    ['capy-save-file', 150_000],
    ['capy-history', 30_000],
  ])
})
