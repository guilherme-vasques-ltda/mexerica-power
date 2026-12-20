import { beforeEach, expect, test } from 'bun:test'

import { addInputRequest } from '@/lib/agent/db/pending-decision'
import { useDb } from '@/lib/test/doubles/db'

import { fakeCollection, fakeDb } from './test-support'

let conversations: ReturnType<typeof fakeCollection>
let current = fakeDb()

useDb({ db: () => current.db() })

beforeEach(() => {
  conversations = fakeCollection([
    {
      sessionId: 's1',
      userId: 'owner',
      memberSettledAt: { amy: new Date('2026-12-19T00:00:00Z') },
      memberSnoozedUntil: { bob: new Date('2027-01-01T00:00:00Z') },
      inputRequests: [],
    },
  ])
  current = fakeDb({ agent_conversations: conversations })
})

test('opening a request_user_decision question wakes snoozed and settled members', async () => {
  await addInputRequest('s1', 'owner', {
    id: 'q1',
    category: 'preference',
    question: 'Which one?',
    askedAt: new Date(),
  })
  await new Promise((resolve) => setTimeout(resolve, 0))

  const doc = conversations.docs[0]!

  expect(doc.memberSettledAt).toBeUndefined()
  expect(doc.memberSnoozedUntil).toBeUndefined()
  expect((doc.memberSnoozeWoke as Record<string, unknown>).bob).toEqual({
    reason: 'question',
    at: expect.any(Date),
  })
})
