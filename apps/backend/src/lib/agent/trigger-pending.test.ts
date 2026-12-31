// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { systemSender } from './message-metadata'
import { TRIGGER_SENDER_PREFIX, scheduledFireStamp } from './trigger-missed-runs'
import { liveTriggerMessages, scheduledTriggerOf } from './trigger-pending'

import type { PendingUserMessage } from './pending-messages'

const stale = new ObjectId().toHexString()
const live = new ObjectId().toHexString()
const event = (id: string) =>
  ({
    id,
    source: 'agent.resource',
    renderedText: 'fixture',
    metadata: systemSender(`${TRIGGER_SENDER_PREFIX}${id}`, 'Fixture', '/test'),
  }) as PendingUserMessage
const other = {
  id: 'other',
  source: 'agent.resource',
  renderedText: 'fixture',
  metadata: systemSender('github', 'GitHub', '/test'),
} as PendingUserMessage

test('only an individual scheduled fire can transfer its provenance through the queue', () => {
  const run = { ...event(live), scheduledTriggerId: live }

  expect(scheduledTriggerOf([run])).toBe(live)
  expect(scheduledTriggerOf([event(live)])).toBeUndefined()
  expect(scheduledTriggerOf([{ ...run, scheduledTriggerId: stale }])).toBeUndefined()
  expect(scheduledTriggerOf([run, other])).toBeUndefined()
  expect(scheduledTriggerOf([{ ...other, scheduledTriggerId: live }])).toBeUndefined()
})

describe('liveTriggerMessages', () => {
  test('drops a deleted Trigger after restore and keeps another Trigger and a resource event', async () => {
    const messages = [event(stale), event(live), other]
    const kept = await liveTriggerMessages('task', messages, {
      archived: async () => false,
      live: async (id) => id === live,
    })

    expect(kept.map((message) => message.id)).toEqual([live, 'other'])
  })

  test('a dropped message its owner had released waits for them again, and no other does', async () => {
    const reopened: string[] = []
    const reopen = async (messageId: string) => reopened.push(messageId)
    const released = { ...event(stale), id: 'released', heldMessage: true as const }

    await liveTriggerMessages('task', [event(stale), released], {
      archived: async () => false,
      live: async () => false,
      reopen,
    })
    expect(reopened).toEqual(['released'])
    const kept = await liveTriggerMessages('task', [{ ...released, ...event(live) }], {
      archived: async () => false,
      live: async () => true,
      reopen,
    })

    expect(kept).toHaveLength(1)
    expect(reopened).toHaveLength(1)
  })

  test('never runs a Trigger while its Task is archived', async () => {
    const kept = await liveTriggerMessages('task', [event(live), other], {
      archived: async () => true,
      live: async () => true,
    })

    expect(kept).toEqual([other])
  })

  test('a paused Trigger drops its queued fires, but not the run its owner asked for', async () => {
    const pressed = { ...event(stale), id: 'pressed', manualFire: true as const }
    const kept = await liveTriggerMessages('task', [event(stale), pressed], {
      archived: async () => false,
      live: async (_id, _sessionId, manual) => manual === true,
    })

    expect(kept).toEqual([pressed])
    expect(scheduledFireStamp({ id: stale, kind: 'manual' })).toEqual({ manualFire: true })
    expect(scheduledFireStamp({ id: stale, kind: 'webhook' })).toEqual({})
  })

  test('an expired balance wait never runs and does not drop ordinary messages', async () => {
    const deadline = '2027-01-02T16:00:00.000Z'
    const held = {
      ...event(live),
      id: 'reserved',
      scheduledTriggerId: live,
      reservedFire: { account: 'owner', runtime: 'local', revision: 1, deadline },
    }
    const now = new Date(deadline)
    const checks = {
      archived: async () => false,
      live: async () => true,
      reserve: async (_id: string, _sessionId: string, stamp: typeof held.reservedFire) =>
        Date.parse(stamp.deadline) > now.getTime(),
    }

    // The sender stamps each new message. Compare the original, even across a clock tick.
    const ordinary = event(live)
    const expected = structuredClone([ordinary, other])

    expect(await liveTriggerMessages('task', [held, ordinary, other], checks)).toEqual(expected)
    now.setTime(now.getTime() - 1)
    expect(await liveTriggerMessages('task', [held, other], checks)).toEqual([held, other])
  })

  test('a fire a reads check let through is dropped when its check no longer stands', async () => {
    const asked: string[] = []
    const gated = { ...event(live), gateConsent: 'owner:1' }
    const kept = await liveTriggerMessages('task', [gated, event(live), other], {
      archived: async () => false,
      live: async () => true,
      gate: async (id, sessionId, consent) => {
        asked.push(`${id}:${sessionId}:${consent}`)

        return false
      },
    })

    expect(kept.map((message) => message.id)).toEqual([live, 'other'])
    expect(asked).toEqual([`${live}:task:owner:1`])
  })

  test('a fire a reads check let through runs while its check still stands', async () => {
    const gated = { ...event(live), gateConsent: 'owner:1' }
    const kept = await liveTriggerMessages('task', [gated], {
      archived: async () => false,
      live: async () => true,
      gate: async () => true,
    })

    expect(kept).toEqual([gated])
  })
})
