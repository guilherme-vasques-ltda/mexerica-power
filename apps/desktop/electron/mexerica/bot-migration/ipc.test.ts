// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { Worker } from 'node:worker_threads'

import { strToU8, zipSync } from 'fflate'

import type { WorkerOptions } from 'node:worker_threads'

test(
  'only the current signed-in account and team may send an approved pick',
  { timeout: 15000 },
  async () => {
    const controller = new AbortController()
    const account = { signal: controller.signal }
    const target = { teamId: 'workspace' }
    const pick = {
      bots: [{ key: 'one', memories: [], skills: [], files: [], schedules: [] }],
      chats: [],
    }
    let capability = false
    const chosenBytes = mock.fn(async () =>
      Buffer.from(
        zipSync({
          'manifest.json': strToU8(
            JSON.stringify({
              format: 'nuphos-bot-bundle',
              version: 1,
              source: { application: 'grok-bot' },
              bots: [{ key: 'one', name: 'One' }],
            }),
          ),
        }),
      ),
    )
    const previewBotImport = mock.fn(
      async (_target: object, _bytes: Uint8Array, copy: boolean, caller: object) => {
        assert.equal(caller, account)

        return { copy }
      },
    )

    mock.module('../../agent/http.ts', {
      namedExports: {
        agentAccount: async () => account,
        callJson: async () => {
          if (!capability) throw Object.assign(new Error('Old server'), { status: 404 })

          return { migration: 1 }
        },
      },
    })
    mock.module('../../account-request.ts', {
      namedExports: { stillCurrent: () => account.signal.throwIfAborted() },
    })
    mock.module('../../agent/bot-import.ts', { namedExports: { chosenBytes, previewBotImport } })
    mock.module('node:worker_threads', {
      namedExports: {
        Worker: class extends Worker {
          constructor(file: string, options: WorkerOptions) {
            assert.match(file, /bot-migration-worker\.cjs$/u)
            super(new URL('./worker.ts', import.meta.url), options)
          }
        },
      },
    })
    const { inspectBotMigration, stageBotMigration } = await import('./ipc.ts')

    try {
      assert.deepEqual(await inspectBotMigration(target.teamId), { error: 'disabled' })
      assert.equal(chosenBytes.mock.callCount(), 0)
      capability = true
      const local = await inspectBotMigration(target.teamId)

      assert.ok(local && 'id' in local)
      await assert.rejects(stageBotMigration({ teamId: 'other' }, local.id, pick))
      assert.equal(previewBotImport.mock.callCount(), 0)
      assert.deepEqual(await stageBotMigration(target, local.id, pick), { copy: false })
      assert.deepEqual(await stageBotMigration(target, local.id, pick, true), { copy: true })
      controller.abort()
      await assert.rejects(stageBotMigration(target, local.id, pick))
      assert.equal(previewBotImport.mock.callCount(), 2)
    } finally {
      controller.abort()
      mock.restoreAll()
    }
  },
)
