import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import { parseLifecycleParam, lifecycleFilterQuery } from './params'
import {
  activeAutomationsForConversation,
  clearMemberLifecycleOnMessage,
  setConversationLifecycle,
} from './store'
import { fakeCollection, fakeDb } from './test-support'
import { wakeConversationLifecycle } from './wake'

import type { Doc } from './test-support'

let conversations: ReturnType<typeof fakeCollection>
let loops: ReturnType<typeof fakeCollection>
let triggers: ReturnType<typeof fakeCollection>
let current = fakeDb()

useDb({
  db: () => current.db(),
})

beforeEach(() => {
  conversations = fakeCollection([
    {
      sessionId: 'shared',
      userId: 'alice',
      participantIds: ['bob'],
      memberSettledAt: { alice: new Date('2026-12-19T00:00:00Z') },
      memberSnoozedUntil: { bob: new Date('2027-01-01T00:00:00Z') },
      memberSnoozeWoke: { bob: { reason: 'question', at: new Date('2026-12-18T00:00:00Z') } },
    },
  ])
  loops = fakeCollection()
  triggers = fakeCollection()
  current = fakeDb({
    agent_conversations: conversations,
    mexerica_loops: loops,
    agent_triggers: triggers,
  })
})

const now = new Date('2026-12-20T12:00:00.000Z')
const until = new Date('2026-12-21T12:00:00.000Z')
const doc = () => conversations.docs[0]!

describe('conversation lifecycle transitions', () => {
  test('active <-> settled and settled -> snoozed -> active', async () => {
    expect(await setConversationLifecycle('shared', 'alice', { state: 'active' }, now)).toEqual({
      settledAt: null,
      snoozedUntil: null,
      wokeReason: null,
    })
    expect(doc().memberSettledAt).toEqual({})

    expect(await setConversationLifecycle('shared', 'alice', { state: 'settled' }, now)).toEqual({
      settledAt: now.toISOString(),
      snoozedUntil: null,
      wokeReason: null,
    })
    expect(doc().memberSettledAt).toEqual({ alice: now })

    expect(
      await setConversationLifecycle('shared', 'alice', { state: 'snoozed', until }, now),
    ).toEqual({
      settledAt: null,
      snoozedUntil: until.toISOString(),
      wokeReason: null,
    })
    expect(doc().memberSettledAt).toEqual({})
    expect(doc().memberSnoozedUntil).toEqual({
      bob: new Date('2027-01-01T00:00:00Z'),
      alice: until,
    })

    expect(await setConversationLifecycle('shared', 'alice', { state: 'active' }, now)).toEqual({
      settledAt: null,
      snoozedUntil: null,
      wokeReason: null,
    })
    expect((doc().memberSnoozedUntil as Doc).alice).toBeUndefined()
  })

  test('snoozed -> settled clears the snooze, and active clears the woke reason', async () => {
    expect(await setConversationLifecycle('shared', 'bob', { state: 'settled' }, now)).toEqual({
      settledAt: now.toISOString(),
      snoozedUntil: null,
      wokeReason: null,
    })
    expect((doc().memberSnoozedUntil as Doc).bob).toBeUndefined()
    expect((doc().memberSnoozeWoke as Doc).bob).toBeUndefined()

    await setConversationLifecycle('shared', 'bob', { state: 'snoozed', until }, now)
    ;(doc().memberSnoozeWoke as Doc).bob = { reason: 'failed', at: now }
    expect(await setConversationLifecycle('shared', 'bob', { state: 'active' }, now)).toEqual({
      settledAt: null,
      snoozedUntil: null,
      wokeReason: null,
    })
  })

  test('one member changes nothing for the others in a shared conversation', async () => {
    await setConversationLifecycle('shared', 'alice', { state: 'active' }, now)

    expect(doc().memberSettledAt).toEqual({})
    expect((doc().memberSnoozedUntil as Doc).bob).toEqual(new Date('2027-01-01T00:00:00Z'))
    expect((doc().memberSnoozeWoke as Doc).bob).toEqual({
      reason: 'question',
      at: new Date('2026-12-18T00:00:00Z'),
    })
  })

  test('returns null when the conversation disappeared', async () => {
    expect(await setConversationLifecycle('missing', 'alice', { state: 'settled' }, now)).toBeNull()
  })
})

describe('reactivation and early wake', () => {
  test('a new message clears only that member’s lifecycle', async () => {
    await clearMemberLifecycleOnMessage('shared', 'bob')

    expect((doc().memberSnoozedUntil as Doc).bob).toBeUndefined()
    expect((doc().memberSnoozeWoke as Doc).bob).toBeUndefined()
    expect((doc().memberSettledAt as Doc).alice).toEqual(new Date('2026-12-19T00:00:00Z'))
  })

  for (const reason of ['approval', 'question', 'failed'] as const) {
    test(`waking for ${reason} ends every mark and records why for the snoozed`, async () => {
      await wakeConversationLifecycle('shared', reason, now)

      expect(doc().memberSettledAt).toBeUndefined()
      expect(doc().memberSnoozedUntil).toBeUndefined()
      expect((doc().memberSnoozeWoke as Doc).bob).toEqual({ reason, at: now })
      expect((doc().memberSnoozeWoke as Doc).alice).toBeUndefined()
    })
  }

  test('a conversation with nothing settled or snoozed is not written', async () => {
    conversations = fakeCollection([{ sessionId: 'plain' }])
    current = fakeDb({ agent_conversations: conversations })
    await wakeConversationLifecycle('plain', 'approval', now)

    expect(conversations.calls.filter((call) => call.method === 'updateOne')).toEqual([])
  })

  test('a failed wake never breaks the turn', async () => {
    conversations.failNext = true

    expect(await wakeConversationLifecycle('shared', 'failed', now)).toBeUndefined()
  })
})

describe('active automations', () => {
  test('counts active loops and enabled triggers that run in the conversation', async () => {
    loops = fakeCollection([
      { sessionId: 'shared', status: 'active' },
      { sessionId: 'shared', status: 'active' },
      { sessionId: 'shared', status: 'paused' },
      { sessionId: 'other', status: 'active' },
    ])
    triggers = fakeCollection([
      { targetSessionId: 'shared', enabled: true, triggerType: 'cron' },
      { targetSessionId: 'shared', enabled: true, triggerType: 'webhook' },
      { targetSessionId: 'shared', enabled: false, triggerType: 'cron' },
      { targetSessionId: 'other', enabled: true, triggerType: 'cron' },
    ])
    current = fakeDb({ mexerica_loops: loops, agent_triggers: triggers })

    expect(await activeAutomationsForConversation('shared')).toEqual({ loops: 2, triggers: 2 })
  })
})

describe('list query parameters', () => {
  test('lifecycle accepts the three states and rejects anything else', () => {
    expect(parseLifecycleParam(undefined)).toBeUndefined()
    expect(parseLifecycleParam('active')).toBe('active')
    expect(parseLifecycleParam('settled')).toBe('settled')
    expect(parseLifecycleParam('snoozed')).toBe('snoozed')
    expect(() => parseLifecycleParam('archived')).toThrow('lifecycle must be')
  })

  test('the filter query separates active, settled and snoozed for one viewer', () => {
    const at = new Date('2026-12-20T12:00:00Z')

    expect(lifecycleFilterQuery('active', 'alice', at)).toEqual({
      'memberSettledAt.alice': { $exists: false },
      $or: [
        { 'memberSnoozedUntil.alice': { $exists: false } },
        { 'memberSnoozedUntil.alice': { $lte: at } },
      ],
    })
    expect(lifecycleFilterQuery('settled', 'alice', at)).toEqual({
      'memberSettledAt.alice': { $exists: true },
    })
    expect(lifecycleFilterQuery('settled', 'alice', at, true)).toEqual({
      $or: [{ 'memberSettledAt.alice': { $exists: true } }, { 'taskCompletion.members': 'alice' }],
    })
    expect(lifecycleFilterQuery('snoozed', 'alice', at)).toEqual({
      'memberSnoozedUntil.alice': { $gt: at },
    })
  })
})
