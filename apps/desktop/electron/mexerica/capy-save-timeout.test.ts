import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

const limits: [string, unknown][] = []
let refusal: object | null = null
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
        if (refusal) throw Object.assign(new Error('Refused'), refusal)

        return {}
      },
    },
  })
  channel = (await import('./bot-bridge.ts')).botBridgeChannels
})

const saving = {
  kind: 'capy-save-file',
  revision: 'a'.repeat(64),
  captain: 'jam_example',
  projectId: 'orchard',
  message: 'msg_1',
  file: 'file_1',
  folder: '',
  expected: { name: 'Report.pdf', size: 1 },
}

test('saving a file waits longer than the other bridge calls', async () => {
  const target = { revision: 'a'.repeat(64), captain: 'jam_example', projectId: 'orchard' }
  const scope = { epoch: 1, userId: 'ana' }
  const call = (op: object) => channel['mexerica:botBridge']({} as never, '0'.repeat(24), op, scope)

  await call(saving)
  await call({ kind: 'capy-history', ...target })
  assert.deepEqual(limits, [
    ['capy-save-file', 150_000],
    ['capy-history', 30_000],
  ])
})

test('a changed file comes back as a value, and other refusals stay errors', async () => {
  const save = () =>
    channel['mexerica:botBridge']({} as never, '0'.repeat(24), saving, {
      epoch: 1,
      userId: 'ana',
    })
  const file = { id: 'file_1', name: 'Report final.pdf', size: 2 }

  refusal = { code: 'capy_file_changed', details: { file } }
  assert.deepEqual(await save(), { changed: file })
  for (const other of [{ code: 'capy_file_changed' }, { code: 'capy_file_unavailable' }]) {
    refusal = other
    await assert.rejects(save(), /Refused/)
  }
  refusal = null
})
