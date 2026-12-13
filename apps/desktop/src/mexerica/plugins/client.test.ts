// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readPluginSnapshot } from './client.ts'

import type { PluginOp } from './contract.ts'

test('chat polling only lists its own session; never refreshes providers or widens scope', async () => {
  const calls: unknown[] = []
  const snapshot = { destinations: [], plans: [], providers: [] }

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        mexericaPlugins: async (teamId: string, op: PluginOp) => {
          calls.push([teamId, op])

          return snapshot
        },
      },
    },
  })
  try {
    assert.equal(await readPluginSnapshot('team-a', 'private-a'), snapshot)
    assert.deepEqual(calls, [['team-a', { kind: 'list', sessionId: 'private-a' }]])
    await readPluginSnapshot('team-b', 'private-b')
    assert.deepEqual(calls[1], ['team-b', { kind: 'list', sessionId: 'private-b' }])
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})
