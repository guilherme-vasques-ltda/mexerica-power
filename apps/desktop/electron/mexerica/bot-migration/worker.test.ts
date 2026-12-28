// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { Worker } from 'node:worker_threads'

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import type { MigrationManifest, MigrationPick } from '../../../shared/mexerica/bot-migration.ts'

const input = {
  format: 'openbot-instance-transfer',
  version: 1,
  source: { appVersion: '1' },
  settings: { mcpServers: [{ name: 'Mail', url: 'local-only' }] },
  agents: [
    {
      key: 'one',
      name: 'One',
      memories: [{ text: 'First' }, { text: 'Second' }],
      files: 'agents/one/files',
    },
    { key: 'two', name: 'Two', description: 'Other' },
  ],
  channels: [{ key: 'both', name: 'Both', members: ['one', 'two'] }],
}

test(
  'one worker can revise a pick, retry and send just the approved items',
  { timeout: 15000 },
  async () => {
    const workerData = zipSync({
      'openbot-transfer.json': strToU8(JSON.stringify(input)),
      'agents/one/files/file.txt': strToU8('Not chosen'),
    })
    const worker = new Worker(new URL('./worker.ts', import.meta.url), {
      workerData,
      transferList: [workerData.buffer as ArrayBuffer],
    })
    const pick: MigrationPick = {
      bots: [{ key: 'one', memories: [1], skills: [], files: [], schedules: [] }],
      chats: [],
    }
    const send = async (selection: MigrationPick) => {
      const reply = once(worker, 'message')

      worker.postMessage(selection)

      return (await reply)[0] as unknown
    }

    try {
      const [{ manifest }] = (await once(worker, 'message')) as [{ manifest: MigrationManifest }]

      assert.deepEqual(manifest.connections, ['Mail'])
      assert.equal(manifest.bots[0]?.files.length, 1)
      assert.equal(manifest.chats.length, 1)
      assert.deepEqual(await send({ ...pick, chats: [{ key: 'both', schedules: [] }] }), {
        error: 'invalid',
      })
      assert.deepEqual(await send({ ...pick, bots: [...pick.bots, ...pick.bots] }), {
        error: 'invalid',
      })
      const response = await send(pick)

      assert.ok(response instanceof Uint8Array)
      assert.deepEqual(response, await send(pick))
      const output = unzipSync(response)

      assert.deepEqual(Object.keys(output), ['manifest.json'])
      const result = JSON.parse(strFromU8(output['manifest.json']!)) as MigrationManifest

      assert.equal(result.bots.length, 1)
      assert.deepEqual(result.bots[0]?.memories, ['Second'])
      assert.equal(result.connections, undefined)
      assert.deepEqual(result.chats, [])
    } finally {
      await worker.terminate()
    }
  },
)
