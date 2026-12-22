// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { MethodCommand } from './contract.ts'

const calls: unknown[][] = []

class AtlasHttpError extends Error {
  readonly status: number

  constructor(status: number) {
    super('refused')
    this.status = status
  }
}
let failure: Error | null = null

mock.module('../../../electron/agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    callJson: async (...args: unknown[]) => {
      calls.push(args)
      if (failure) throw failure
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

test('a proposal is read and answered by fixed requests, and an old server means none', async () => {
  const proposals = memoryMethodChannels['mexerica:methodProposals']
  const id = 'c'.repeat(64)

  calls.length = 0
  await proposals(null, team, { kind: 'open', sessionId: 'chat-1' })
  await proposals(null, team, { kind: 'answer', id, revision: 3, accept: true })
  assert.deepEqual(calls, [
    ['GET', `/agent/method-proposals/chat-1?teamId=${team}`],
    ['POST', `/agent/method-proposals/${id}/answer?teamId=${team}`, { revision: 3, accept: true }],
  ])
  assert.throws(() => proposals(null, 'other', { kind: 'open', sessionId: 'chat-1' }))
  assert.throws(() => proposals(null, team, { kind: 'open', sessionId: '../memories' }))
  assert.throws(() =>
    proposals(null, team, { kind: 'answer', id: '../x', revision: 1, accept: true }),
  )

  failure = new AtlasHttpError(404)
  assert.equal(await proposals(null, team, { kind: 'open', sessionId: 'chat-1' }), null)
  await assert.rejects(async () =>
    proposals(null, team, { kind: 'answer', id, revision: 3, accept: true }),
  )
  failure = new AtlasHttpError(500)
  await assert.rejects(async () => proposals(null, team, { kind: 'open', sessionId: 'chat-1' }))
})
