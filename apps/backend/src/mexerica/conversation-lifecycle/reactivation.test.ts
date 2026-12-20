import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import { restoreArchivedForTurn } from '@/routes/agent/turn-unarchive'

import { fakeCollection, fakeDb } from './test-support'

let conversations: ReturnType<typeof fakeCollection>
let current = fakeDb()

useDb({ db: () => current.db() })

beforeEach(() => {
  conversations = fakeCollection([
    {
      sessionId: 's1',
      memberSettledAt: { amy: new Date('2026-12-19T00:00:00Z'), bob: new Date() },
      memberSnoozedUntil: { amy: new Date('2027-01-01T00:00:00Z') },
      memberSnoozeWoke: {
        amy: { reason: 'question', at: new Date() },
        bob: { reason: 'failed', at: new Date() },
      },
    },
  ])
  current = fakeDb({ agent_conversations: conversations })
})

const turn = (userId: string, origin?: 'trigger') => ({
  userId,
  ...(origin ? { origin } : {}),
  messages: [],
})

describe('a new message reactivates the conversation for its sender', () => {
  test('clears that member’s settled, snooze and woke mark, leaving others alone', async () => {
    await restoreArchivedForTurn(conversations.docs[0] as never, turn('amy'))

    const doc = conversations.docs[0]!
    const settled = doc.memberSettledAt as Record<string, unknown>
    const snoozed = doc.memberSnoozedUntil as Record<string, unknown>
    const woke = doc.memberSnoozeWoke as Record<string, unknown>

    expect(settled.amy).toBeUndefined()
    expect(snoozed.amy).toBeUndefined()
    expect(woke.amy).toBeUndefined()
    expect(settled.bob).toBeInstanceOf(Date)
    expect(woke.bob).toBeDefined()
  })

  test('a trigger event does not reactivate it', async () => {
    await restoreArchivedForTurn(conversations.docs[0] as never, turn('amy', 'trigger'))

    const doc = conversations.docs[0]!

    expect((doc.memberSettledAt as Record<string, unknown>).amy).toBeInstanceOf(Date)
    expect(doc.memberSnoozedUntil).toBeDefined()
    expect(conversations.calls.filter((call) => call.method === 'updateOne')).toEqual([])
  })
})
