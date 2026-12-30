import assert from 'node:assert/strict'
import { test } from 'node:test'

import { homeRequest } from '../home/contract.ts'

const triggerId = 'f'.repeat(24)
const taskId = '64b5f1c2-e4b0-41d2-a3e4-f5aa6b7c8d9e'
const path = `/teams/team/mexerica-home/trigger-gate-reads/${triggerId}/trial`

test('uses the signed-in home operations for a specific automation', () => {
  assert.deepEqual(homeRequest('team', { kind: 'savingsTrial', triggerId }), {
    method: 'GET',
    path,
  })
  assert.deepEqual(
    homeRequest('team', { kind: 'startSavingsTrial', triggerId, taskId, consent: true }),
    {
      method: 'POST',
      path,
      body: { taskId, consent: true },
    },
  )
  assert.deepEqual(homeRequest('team', { kind: 'discardSavingsTrial', triggerId, id: taskId }), {
    method: 'DELETE',
    path,
    body: { id: taskId },
  })
})

test('refuses untrusted paths, task IDs and permission values at the IPC boundary', () => {
  assert.throws(() => homeRequest('team', { kind: 'savingsTrial', triggerId: '../other' }))
  assert.throws(() =>
    homeRequest('team', { kind: 'startSavingsTrial', triggerId, taskId: 'x', consent: true }),
  )
  assert.throws(() =>
    homeRequest('team', { kind: 'startSavingsTrial', triggerId, taskId, consent: 'true' } as never),
  )
})
