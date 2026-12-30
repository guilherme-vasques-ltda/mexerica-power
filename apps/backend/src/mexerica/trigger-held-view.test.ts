import { describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { serializeTrigger } from '@/lib/agent/trigger-service/shared'

import { triggerHeldView } from './trigger-held-view'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const now = new Date('2026-12-20T18:02:00Z')
const trigger = {
  triggerType: 'webhook',
  name: 'Incoming requests',
  enabled: true,
  messageTemplate: 'Review the incoming request',
  lastRunAt: new Date('2026-12-20T18:01:00Z'),
  minIntervalSeconds: 120,
  heldDeliveries: [{ payload: { fixture: 'never returned' } }, { payload: 'second' }],
} as AgentTrigger

describe('waiting event requests', () => {
  test('an active window gives the retained count and earliest opportunity', () => {
    expect(triggerHeldView(trigger, now)).toEqual({
      count: 2,
      nextEligibleAt: '2026-12-20T18:03:00.000Z',
    })
    expect(triggerHeldView({ ...trigger, triggerType: 'composio' }, now)?.count).toBe(2)
  })

  test('late and indeterminate windows show the retained count only', () => {
    for (const patch of [
      { lastRunAt: new Date('2026-12-20T17:00:00Z') },
      { lastRunAt: undefined },
      { minIntervalSeconds: 0 },
      { expiresAt: new Date('2026-12-20T18:02:30Z') },
    ])
      expect(triggerHeldView({ ...trigger, ...patch }, now)).toEqual({ count: 2 })
  })

  test('paused, expired and empty views have no waiting indicator', () => {
    for (const patch of [
      { enabled: false },
      { expiresAt: now },
      { heldDeliveries: [] },
      { heldDeliveries: undefined },
      { triggerType: 'cron' as const },
    ])
      expect(triggerHeldView({ ...trigger, ...patch }, now)).toBeUndefined()
  })

  test('the owner gets a concise view, and raw delivery contents stay on the server', () => {
    const forOwner = serializeTrigger(trigger, { exposeHeldView: true })
    const forReader = serializeTrigger(trigger)

    expect(forOwner.heldView?.count).toBe(2)
    expect(forReader).not.toHaveProperty('heldView')
    for (const view of [forOwner, forReader, serializeTrigger(trigger, true)]) {
      expect(view).not.toHaveProperty('heldDeliveries')
      expect(JSON.stringify(view)).not.toContain('never returned')
    }
  })

  test('the server can disable the indicator without changing retained requests', () => {
    const original = config.mexericaTriggerHeldView

    config.mexericaTriggerHeldView = false

    try {
      expect(triggerHeldView(trigger, now)).toBeUndefined()
      expect(trigger.heldDeliveries).toHaveLength(2)
    } finally {
      config.mexericaTriggerHeldView = original
    }
  })
})
