import { beforeEach, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import type { AgentConversation } from '@/lib/agent/db'
import type * as dbActual from '@/lib/db'

let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
useIdentity({ getTeamMembership: (async () => ({ role: 'VIEWER' })) as never })

const {
  assertJournalSessionsReadable,
  journalConversationTitle,
  normalizeJournalRange,
  unreadableSessionIds,
} = await import('./shared')

const TEAM = 'team'

beforeEach(() => {
  memory = portabilityDb()
  memory.rows('agent_conversations').push(
    { sessionId: 'private', userId: 'owner', teamId: TEAM, generalAccess: 'none', title: 'Secret' },
    {
      sessionId: 'invited',
      userId: 'owner',
      teamId: TEAM,
      generalAccess: 'none',
      participantIds: ['viewer'],
      title: 'Shared',
    },
    { sessionId: 'legacy', userId: 'owner', teamId: TEAM, title: 'Team' },
  )
})

test('only sessions the viewer may not open are withheld', async () => {
  const ids = ['private', 'invited', 'legacy', 'gone']

  expect([...(await unreadableSessionIds(ids, 'viewer'))]).toEqual(['private'])
  expect([...(await unreadableSessionIds(ids, 'owner'))]).toEqual([])
})

test('asking for a private session by id answers not found', async () => {
  await expect(assertJournalSessionsReadable(['private'], 'viewer')).rejects.toMatchObject({
    status: 404,
  })
  await assertJournalSessionsReadable(['invited', 'legacy'], 'viewer')
  await assertJournalSessionsReadable(['private'], 'owner')
})

test('a private title is withheld from anyone it was not shared with', () => {
  const secret = memory.rows('agent_conversations')[0] as AgentConversation

  expect(journalConversationTitle(secret, 'viewer')).toBe('Private session')
  expect(journalConversationTitle(secret, 'owner')).toBe('Secret')
})

test('the journal treats equivalent timestamps as the same inclusive bound', () => {
  expect(normalizeJournalRange('2026-12-21T00:00:00Z', '2026-12-20T21:00:00-03:00')).toEqual({
    from: '2026-12-21T00:00:00.000Z',
    to: '2026-12-21T00:00:00.000Z',
  })
  expect(normalizeJournalRange(undefined, undefined)).toEqual({ from: null, to: null })
})

test('the journal rejects invalid and reversed bounds', () => {
  expect(() => normalizeJournalRange('invalid', undefined)).toThrow()
  expect(() => normalizeJournalRange('2026-12-21T00:00:01Z', '2026-12-20T21:00:00-03:00')).toThrow()
})
