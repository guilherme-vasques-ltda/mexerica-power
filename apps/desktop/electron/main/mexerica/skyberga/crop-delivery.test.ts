// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCropDelivery } from './crop-delivery.ts'
import type { PostTransfer } from '../../../fileTransfer/types.ts'

const grant = {
  sessionId: 'session',
  generation: 3,
  conversationId: 'chat',
  userId: 'owner',
  deviceId: 'mac',
  mode: 'show',
} as const
const groupId = 'a'.repeat(24)
const file = {
  id: 'item',
  fileName: 'Skyberga.png',
  relPath: 'Skyberga.png',
  size: 3,
  status: 'ready',
}

for (const scenario of [
  'accepted',
  'accepted without a question',
  'no host',
  'other chat',
  'expired',
  'revoked',
  'changed chat',
  'failed upload',
  'bad receipt',
]) {
  test('confirmed crop delivery: ' + scenario, async () => {
    const accepted = scenario.startsWith('accepted')
    const cropOnly = scenario === 'accepted without a question' ? true : undefined
    const job = new AbortController()
    const bytes = Uint8Array.of(11, 22, 33)
    const calls: string[] = []
    const taken: unknown[] = []
    let live = { teamId: 'team', conversationId: 'chat' }
    const post: PostTransfer = async <T>(
      team: string,
      chat: string | undefined,
      suffix: string,
    ) => {
      assert.equal(team, 'team')
      assert.equal(chat, 'chat')
      calls.push(suffix ? 'finalize' : 'create')
      if (scenario === 'revoked') job.abort()
      if (scenario === 'changed chat') live = { ...live, conversationId: 'another' }

      return (
        suffix
          ? { groupId, status: scenario === 'bad receipt' ? 'failed' : 'ready', files: [file] }
          : { groupId, files: [{ ...file, uploadUrl: 'https://store.invalid/crop' }] }
      ) as T
    }
    const delivery = createCropDelivery({
      transport: async () => post,
      host: () => (scenario === 'no host' ? null : live),
      accept: (place, part, standalone) => void taken.push([place, part, standalone]),
      put: async (_url, request) => {
        assert.equal(request?.body, bytes)
        assert.equal(request?.redirect, 'error')
        calls.push('put')
        if (scenario === 'failed upload') throw new Error('offline')

        return new Response()
      },
    })
    const result = Promise.resolve(
      delivery.send({ id: scenario === 'other chat' ? 'other' : 'chat', name: 'chat' }, bytes, {
        grant,
        selectionId: 'selection',
        signal: job.signal,
        expiresAt: Date.now() + (scenario === 'expired' ? -1 : 30000),
        ...(cropOnly && { cropOnly }),
      }),
    )

    if (accepted) {
      await result
      assert.deepEqual(calls, ['create', 'put', 'finalize'])
    } else {
      await assert.rejects(result)
      if (!['failed upload', 'bad receipt'].includes(scenario)) assert.ok(!calls.includes('put'))
    }
    const part = {
      type: 'transfer-upload',
      status: 'ready',
      groupId,
      files: [{ fileName: 'Skyberga.png', size: 3, status: 'ready' }],
    }

    assert.deepEqual(taken, accepted ? [[live, part, cropOnly]] : [])
    assert.deepEqual(bytes, new Uint8Array(3))
  })
}
