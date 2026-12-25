// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCropDelivery } from './crop-delivery.ts'
import { isHostEvent, isPanelRequest } from './host-wire.ts'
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
  'no host',
  'other chat',
  'expired',
  'declined',
  'revoked',
  'changed frame',
  'failed upload',
  'bad receipt',
  'no acknowledgement',
]) {
  test('confirmed crop delivery: ' + scenario, async () => {
    const job = new AbortController()
    const bytes = Uint8Array.of(11, 22, 33)
    const calls: string[] = []
    const taken: string[] = []
    const repeated: boolean[] = []
    const frame = {
      send(_ch: string, event: unknown) {
        assert.ok(isHostEvent(event))
        const offer = event.request

        assert.ok(offer.type === 'cropReady' || offer.type === 'cropCheck')
        assert.equal(offer.generation, 3)
        assert.equal(offer.selectionId, 'selection')
        assert.doesNotMatch(JSON.stringify(event), /uploadUrl|bytes|https:/)
        calls.push(offer.type)
        const accepted =
          scenario !== 'declined' &&
          !(scenario === 'no acknowledgement' && offer.type === 'cropReady')

        assert.ok(isPanelRequest({ type: 'cropAck', id: offer.id, accepted }))
        if (delivery.ack(offer.id, accepted)) taken.push(offer.type)
        // Checked at the end: `send` swallows what this throws.
        repeated.push(delivery.ack(offer.id, true), delivery.ack('unknown', true))
      },
    }
    let live = frame
    const post: PostTransfer = async <T>(
      team: string,
      chat: string | undefined,
      suffix: string,
    ) => {
      assert.equal(team, 'team')
      assert.equal(chat, 'chat')
      calls.push(suffix ? 'finalize' : 'create')
      if (scenario === 'revoked') job.abort()
      if (scenario === 'changed frame') live = { ...frame }

      return (
        suffix
          ? { groupId, status: scenario === 'bad receipt' ? 'failed' : 'ready', files: [file] }
          : { groupId, files: [{ ...file, uploadUrl: 'https://store.invalid/crop' }] }
      ) as T
    }
    const delivery = createCropDelivery({
      transport: async () => post,
      host: () => (scenario === 'no host' ? null : { teamId: 'team', frame: live }),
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
      }),
    )

    if (scenario === 'accepted') {
      await result
      assert.deepEqual(calls, ['cropCheck', 'create', 'put', 'finalize', 'cropReady'])
    } else {
      await assert.rejects(result)
      if (!['failed upload', 'bad receipt', 'no acknowledgement'].includes(scenario))
        assert.ok(!calls.includes('put'))
    }
    assert.ok(!repeated.includes(true), 'an answer counts once, and only for a known offer')
    assert.deepEqual(taken, scenario === 'accepted' ? ['cropReady'] : [])
    assert.deepEqual(bytes, new Uint8Array(3))
  })
}
