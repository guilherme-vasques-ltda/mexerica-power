// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { MethodCommand } from './contract.ts'

const calls: unknown[][] = []

mock.module('../../../electron/agent/http.ts', {
  namedExports: {
    callJson: async (...args: unknown[]) => {
      calls.push(args)
    },
    teamQuery: (id: string) => `?teamId=${encodeURIComponent(id)}`,
  },
})
const { memoryMethodChannels } = await import('../../../electron/mexerica/memory-methods.ts')
const send = memoryMethodChannels['mexerica:memoryMethods']
const team = 'a'.repeat(24)

test('only two fixed HTTP requests, account and team cannot be passed as paths', async () => {
  const cmd = {
    kind: 'confirm' as const,
    id: 'b'.repeat(64),
    revision: 'rev',
    taskId: 'task',
    recordId: 'turn',
    attested: true as const,
  }

  await send(null, team, { kind: 'list' })
  await send(null, team, cmd)
  assert.throws(() => send(null, `${team}&teamId=other`, { kind: 'list' }))
  assert.throws(() => send(null, team, { kind: '../../skills' } as unknown as MethodCommand))
  assert.deepEqual(calls, [
    ['GET', `/agent/memory-methods?teamId=${team}`],
    ['POST', `/agent/memory-methods?teamId=${team}`, cmd],
  ])
})
