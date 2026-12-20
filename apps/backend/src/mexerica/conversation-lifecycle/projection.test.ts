import { describe, expect, test } from 'bun:test'

import { serializeConversationForViewer } from '@/routes/agent/conversation-view'

import type { NuphosUser } from '@/lib/identity'

const viewer = (id: string) => ({ id }) as NuphosUser
const serialize = (doc: Record<string, unknown> & { userId: string }, id: string) =>
  serializeConversationForViewer(doc, viewer(id), new Map(), null, 'reply')

describe('conversation view lifecycle projection', () => {
  test('is always present, per viewer and without leaking raw member maps', () => {
    const settled = new Date('2026-12-19T10:00:00.000Z')
    const future = new Date('2030-01-01T10:00:00.000Z')
    const doc = {
      userId: 'owner',
      teamId: 'team',
      participantIds: ['amy', 'daniel'],
      memberSettledAt: { amy: settled },
      memberSnoozedUntil: { daniel: future },
      memberSnoozeWoke: { daniel: { reason: 'failed', at: settled } },
    }

    const amy = serialize(doc, 'amy')
    const daniel = serialize(doc, 'daniel')
    const owner = serialize(doc, 'owner')

    expect(amy.lifecycle).toEqual({
      settledAt: settled.toISOString(),
      snoozedUntil: null,
      wokeReason: null,
    })
    expect(daniel.lifecycle).toEqual({
      settledAt: null,
      snoozedUntil: future.toISOString(),
      wokeReason: 'failed',
    })
    expect(owner.lifecycle).toEqual({
      settledAt: null,
      snoozedUntil: null,
      wokeReason: null,
    })
    for (const field of ['memberSettledAt', 'memberSnoozedUntil', 'memberSnoozeWoke'])
      expect(amy).not.toHaveProperty(field)
  })

  test('an expired snooze is sent as null, so the conversation reads as active', () => {
    const past = new Date('2020-01-01T00:00:00.000Z')

    expect(
      serialize({ userId: 'owner', memberSnoozedUntil: { amy: past } }, 'amy').lifecycle,
    ).toEqual({ settledAt: null, snoozedUntil: null, wokeReason: null })
  })
})
