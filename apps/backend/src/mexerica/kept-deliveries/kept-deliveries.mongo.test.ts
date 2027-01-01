// MEP-1716: a webhook already answered is delivered by another server when the one that took it
// dies, once. Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { fireMessageId } from '@/lib/agent/trigger-executor'
import { claimWindow, combineDeliveries, wrapHeldDelivery } from '@/lib/agent/trigger-held-claim'
import { closeDb, connectDb } from '@/lib/db'
import { useTriggerExecutor } from '@/lib/test/doubles/trigger-executor'

import { delivering, fireKept, keepDelivery } from './keep'
import { sweepKeptDeliveries } from './sweep'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const _id = new ObjectId()
const sessionId = `kept-${_id.toHexString()}`
const redisEnabled = config.redis.enabled
const fires: { payload: unknown; fireId?: string }[] = []
let run: Promise<string | undefined> = Promise.resolve(undefined)

useTriggerExecutor({
  fireTrigger: (_trigger, payload, { fireId }) => {
    fires.push({ payload, fireId })

    return Promise.resolve({ sessionId, run })
  },
})

const trigger = async () => (await agentTriggers().findOne({ _id }))!
const kept = async () => (await trigger()).keptDeliveries ?? []
/** The server that had it is gone, and has said nothing for a while. */
const dies = async () => {
  delivering.clear()
  await agentTriggers().updateOne({ _id }, { $set: { 'keptDeliveries.$[].nextAt': new Date(0) } })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a webhook whose server died', () => {
  beforeAll(async () => {
    config.redis.enabled = false
    await connectDb()
  })
  beforeEach(async () => {
    fires.length = 0
    run = Promise.resolve(undefined)
    delivering.clear()
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ sessionId })
    await agentTriggers().deleteMany({ _id })
    await agentConversations().insertOne({ sessionId, userId: 'u', teamId: 't' } as never)
    await agentTriggers().insertOne({
      _id,
      userId: 'u',
      teamId: 't',
      name: 'Orders',
      triggerType: 'webhook',
      enabled: true,
      targetSessionId: sessionId,
    } as unknown as AgentTrigger)
  })
  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ sessionId })
    await agentTriggers().deleteMany({ _id })
    config.redis.enabled = redisEnabled
    await closeDb()
  })

  test('is delivered by another one, once, under the same id', async () => {
    await keepDelivery(await trigger(), { n: 1 }, undefined, 'one')
    await dies()
    await Promise.all([sweepKeptDeliveries(), sweepKeptDeliveries(), sweepKeptDeliveries()])
    expect(fires).toEqual([{ payload: { n: 1 }, fireId: 'one' }])
    await Bun.sleep(100)
    expect(await kept()).toEqual([])
  })

  test('is left alone while its server is delivering it, however long that takes', async () => {
    const turn = Promise.withResolvers<undefined>()

    run = turn.promise
    await keepDelivery(await trigger(), { n: 1 }, undefined, 'slow')
    await fireKept(await trigger(), combineDeliveries([wrapHeldDelivery({ n: 1 })]), 'slow')
    await agentTriggers().updateOne({ _id }, { $set: { 'keptDeliveries.$[].nextAt': new Date(0) } })
    await sweepKeptDeliveries()
    expect(fires).toHaveLength(1)
    expect((await kept())[0]!.nextAt.getTime()).toBeGreaterThan(Date.now())

    turn.resolve(undefined)
    await Bun.sleep(100)
    expect(await kept()).toEqual([])
  })

  test('does not run again when the conversation already has it', async () => {
    await keepDelivery(await trigger(), { n: 1 }, undefined, 'stored')
    await agentMessages().insertOne({
      sessionId,
      userId: 'u',
      messageId: fireMessageId(_id.toHexString(), 'stored'),
    } as never)
    await dies()
    await sweepKeptDeliveries()
    expect(fires).toEqual([])
    expect(await kept()).toEqual([])
  })

  test('held deliveries taken together are delivered together', async () => {
    await agentTriggers().updateOne(
      { _id },
      { $set: { heldDeliveries: [wrapHeldDelivery({ n: 1 }), wrapHeldDelivery({ $n: 2 })] } },
    )
    await claimWindow(await trigger(), { n: 3 }, undefined, 'together')
    expect((await trigger()).heldDeliveries).toBeUndefined()
    await dies()
    await sweepKeptDeliveries()
    expect(fires).toEqual([
      {
        payload: { coalesced: 3, deliveries: [{ n: 1 }, { $n: 2 }, { n: 3 }] },
        fireId: 'together',
      },
    ])
  })

  test('a paused Trigger lets go of it', async () => {
    await keepDelivery(await trigger(), { n: 1 }, undefined, 'paused')
    await agentTriggers().updateOne({ _id }, { $set: { enabled: false } })
    await dies()
    await sweepKeptDeliveries()
    expect(fires).toEqual([])
    expect(await kept()).toEqual([])
  })
})
