import { describe, expect, test } from 'bun:test'

import {
  CONVERSATION_LIFECYCLE_EXAMPLE,
  CONVERSATION_LIFECYCLE_STATES,
  CONVERSATION_WAKE_REASONS,
  MAX_CONVERSATION_SNOOZE_MS,
} from './contract'
import { ConversationLifecycleInputError, lifecycleOf, planLifecycleUpdate } from './lifecycle'

import type { ConversationLifecycle } from './contract'

describe('conversation lifecycle projection', () => {
  const now = new Date('2026-12-20T12:00:00.000Z')

  test('always sends the contract shape, empty when nothing is set', () => {
    const lifecycle = lifecycleOf({}, 'alice', now)

    expect(lifecycle).toEqual({ settledAt: null, snoozedUntil: null, wokeReason: null })
    expect(Object.keys(lifecycle).sort((a, b) => a.localeCompare(b))).toEqual(
      Object.keys(CONVERSATION_LIFECYCLE_EXAMPLE.lifecycle).sort((a, b) => a.localeCompare(b)),
    )
  })

  test('follows the fixed contract fixture', () => {
    const example = CONVERSATION_LIFECYCLE_EXAMPLE.lifecycle as ConversationLifecycle

    expect(typeof example.settledAt).toBe('string')
    expect(example.snoozedUntil).toBeNull()
    expect(example.wokeReason).toBeNull()
    expect(CONVERSATION_LIFECYCLE_STATES).toEqual(['active', 'settled', 'snoozed'])
    expect(CONVERSATION_WAKE_REASONS).toEqual(['approval', 'question', 'failed'])
    expect(CONVERSATION_LIFECYCLE_EXAMPLE.activeAutomations).toEqual({
      loops: expect.any(Number),
      triggers: expect.any(Number),
    })
  })

  test('is per viewer and hides an expired snooze', () => {
    const settledAt = new Date('2026-12-19T10:00:00.000Z')
    const future = new Date('2026-12-21T09:00:00.000Z')
    const past = new Date('2026-12-20T11:00:00.000Z')
    const doc = {
      memberSettledAt: { alice: settledAt },
      memberSnoozedUntil: { bob: future, carol: past },
      memberSnoozeWoke: { alice: { reason: 'approval' as const, at: now } },
    }

    expect(lifecycleOf(doc, 'alice', now)).toEqual({
      settledAt: settledAt.toISOString(),
      snoozedUntil: null,
      wokeReason: 'approval',
    })
    expect(lifecycleOf(doc, 'bob', now)).toEqual({
      settledAt: null,
      snoozedUntil: future.toISOString(),
      wokeReason: null,
    })
    expect(lifecycleOf(doc, 'carol', now)).toEqual({
      settledAt: null,
      snoozedUntil: null,
      wokeReason: null,
    })
  })
})

describe('conversation lifecycle input validation', () => {
  const now = new Date('2026-12-20T12:00:00.000Z')

  test('accepts the three states and a future snooze up to one year', () => {
    expect(planLifecycleUpdate({ state: 'active' }, now)).toEqual({ state: 'active' })
    expect(planLifecycleUpdate({ state: 'settled' }, now)).toEqual({ state: 'settled' })
    const until = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString()
    const edge = new Date(now.getTime() + MAX_CONVERSATION_SNOOZE_MS).toISOString()

    expect(planLifecycleUpdate({ state: 'snoozed', until }, now)).toEqual({
      state: 'snoozed',
      until: new Date(until),
    })
    expect(planLifecycleUpdate({ state: 'snoozed', until: edge }, now)).toEqual({
      state: 'snoozed',
      until: new Date(edge),
    })
  })

  test('refuses invalid states, invalid bodies, past dates and more than one year', () => {
    const bad = [
      null,
      [],
      'active',
      {},
      { state: 'archived' },
      { state: 'snoozed' },
      { state: 'snoozed', until: 123 },
      { state: 'snoozed', until: 'not-a-date' },
      { state: 'snoozed', until: new Date(now.getTime() - 1).toISOString() },
      { state: 'snoozed', until: now.toISOString() },
      {
        state: 'snoozed',
        until: new Date(now.getTime() + MAX_CONVERSATION_SNOOZE_MS + 1).toISOString(),
      },
    ]

    for (const input of bad) {
      expect(() => planLifecycleUpdate(input, now)).toThrow(ConversationLifecycleInputError)
    }
  })
})
