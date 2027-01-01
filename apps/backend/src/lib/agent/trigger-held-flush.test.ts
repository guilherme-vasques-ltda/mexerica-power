import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'
import { useTriggerExecutor } from '@/lib/test/doubles/trigger-executor'

import { wrapHeldDelivery } from './trigger-held-claim'

import type { AgentTrigger } from './trigger-db'

let stored: Partial<AgentTrigger> | undefined
let windowOpen = true
const fires: unknown[] = []
const fireOptions: Record<string, unknown>[] = []
const kinds: unknown[] = []
const reflushes: number[] = []

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve(stored),
      updateOne: () => Promise.resolve({ modifiedCount: 1 }),
      findOneAndUpdate: () => Promise.resolve(windowOpen ? stored : null),
    }),
  }),
})
useTriggerExecutor({
  fireTrigger: (_trigger, payload, options) => {
    fires.push(payload)
    if (options) fireOptions.push(options)
    kinds.push(options?.runKind)

    return Promise.resolve({ sessionId: 's', run: Promise.resolve() })
  },
})
const enqueue = (delayMs: number) => {
  reflushes.push(delayMs)

  return Promise.resolve(true)
}
const { flushHeldDeliveries } = await import('./trigger-held-flush')

function held(heldDeliveries: unknown[], enabled = true): Partial<AgentTrigger> {
  return { _id: new ObjectId(), enabled, minIntervalSeconds: 60, heldDeliveries }
}

beforeEach(() => {
  fires.length = 0
  fireOptions.length = 0
  kinds.length = 0
  reflushes.length = 0
  windowOpen = true
})

describe('flushHeldDeliveries', () => {
  test('fires everything held as one delivery', async () => {
    stored = held([{ n: 1 }, { n: 2 }])
    await flushHeldDeliveries(String(stored._id), enqueue)

    expect(fires).toEqual([{ coalesced: 2, deliveries: [{ n: 1 }, { n: 2 }] }])
  })

  test('fires a single held delivery as it came', async () => {
    stored = held([{ n: 1 }])
    await flushHeldDeliveries(String(stored._id), enqueue)

    expect(fires).toEqual([{ n: 1 }])
    expect(kinds).toEqual(['webhook'])
  })

  test('runs held account events as event runs, not webhook runs', async () => {
    stored = { ...held([{ n: 1 }]), triggerType: 'composio' }
    await flushHeldDeliveries(String(stored._id), enqueue)

    expect(kinds).toEqual(['event'])
  })

  test('does nothing when nothing is held or the Trigger is off', async () => {
    stored = held([])
    await flushHeldDeliveries(String(stored._id), enqueue)
    stored = held([{ n: 1 }], false)
    await flushHeldDeliveries(String(stored._id), enqueue)

    expect(fires).toEqual([])
  })

  test('waits again if the window has not opened', async () => {
    stored = { ...held([{ n: 1 }]), lastRunAt: new Date() }
    windowOpen = false
    await flushHeldDeliveries(String(stored._id), enqueue)

    expect(fires).toEqual([])
    expect(reflushes).toHaveLength(1)
  })

  test('preserves metadata on a single held envelope and exposes deliveryIds[] when coalesced', async () => {
    stored = held([
      wrapHeldDelivery({ n: 1 }, { source: 'github', event: 'push', deliveryId: 'gh-1' }),
    ])
    await flushHeldDeliveries(String(stored._id), enqueue)

    expect(fires).toEqual([{ n: 1 }])
    expect(fireOptions[0]).toEqual({
      runKind: 'webhook',
      webhookSource: 'github',
      webhookEvent: 'push',
      deliveryId: 'gh-1',
      fireId: expect.any(String),
    })

    fires.length = 0
    fireOptions.length = 0
    stored = held([
      wrapHeldDelivery({ n: 1 }, { source: 'github', event: 'push', deliveryId: 'gh-1' }),
      wrapHeldDelivery({ n: 2 }, { source: 'stripe', event: 'charge.paid', deliveryId: 'evt-2' }),
    ])
    await flushHeldDeliveries(String(stored._id), enqueue)

    expect(fires).toEqual([
      { coalesced: 2, deliveries: [{ n: 1 }, { n: 2 }], deliveryIds: ['gh-1', 'evt-2'] },
    ])
    expect(fireOptions[0]).toEqual({
      runKind: 'webhook',
      deliveryIds: ['gh-1', 'evt-2'],
      fireId: expect.any(String),
    })
  })

  test('prevents raw payload with __held key from spoofing held metadata', async () => {
    const spoofed = {
      __held: true,
      __heldAt: '2026-12-17T00:00:00.000Z',
      payload: { real: false },
      meta: { source: 'spoof', deliveryId: 'evil-id' },
    }

    stored = held([wrapHeldDelivery(spoofed)])
    await flushHeldDeliveries(String(stored._id), enqueue)

    expect(fires).toEqual([spoofed])
    expect(fireOptions[0]).toEqual({ runKind: 'webhook', fireId: expect.any(String) })
  })
})
