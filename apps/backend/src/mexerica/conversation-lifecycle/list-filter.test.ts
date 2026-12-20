import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { taskCompletionListing } from '@/mexerica/task-completion/list'
import { getConversations } from '@/lib/agent/db/conversations-list'

import { fakeCollection, fakeDb } from './test-support'

let conversations: ReturnType<typeof fakeCollection>
const queries: Record<string, unknown>[] = []
let current = fakeDb()

useDb({ db: () => current.db() })

beforeEach(() => {
  conversations = fakeCollection()
  queries.length = 0
  const collection = conversations
  const originalFind = collection.find.bind(collection)

  collection.find = (filter = {}) => {
    const cursor = originalFind(filter)

    queries.push(filter)

    return cursor
  }
  current = fakeDb({ agent_conversations: collection })
})

const TEAM = '64b5f1c2e4b0a1d2c3e4f5a6'
const VIEWER = '642802f4c38340345aa2384d'

const clauses = (query: Record<string, unknown>) => query.$and as Record<string, unknown>[]

describe('conversation list lifecycle filter', () => {
  test('absent keeps the old query without a lifecycle clause', async () => {
    await getConversations(VIEWER, { teamId: TEAM, archived: 'exclude' })

    const query = queries.at(-1)!
    const lifecycleKeys = clauses(query).filter((clause) =>
      JSON.stringify(clause).includes('memberSettledAt'),
    )

    expect(lifecycleKeys).toEqual([])
    expect(JSON.stringify(query)).not.toContain('memberSnoozedUntil')
  })

  test('active excludes settled and future snoozes for the viewer', async () => {
    await getConversations(VIEWER, { teamId: TEAM, archived: 'exclude', lifecycle: 'active' })

    const query = queries.at(-1)!

    expect(clauses(query)).toContainEqual({
      [`memberSettledAt.${VIEWER}`]: { $exists: false },
      $or: [
        { [`memberSnoozedUntil.${VIEWER}`]: { $exists: false } },
        { [`memberSnoozedUntil.${VIEWER}`]: { $lte: expect.any(Date) } },
      ],
    })
  })

  test('settled and snoozed filter by the viewer’s own marks', async () => {
    await getConversations(VIEWER, { teamId: TEAM, archived: 'exclude', lifecycle: 'settled' })
    expect(clauses(queries.at(-1)!)).toContainEqual({
      [`memberSettledAt.${VIEWER}`]: { $exists: true },
    })

    await getConversations(VIEWER, {
      teamId: TEAM,
      archived: 'exclude',
      lifecycle: 'settled',
      taskCompletion: taskCompletionListing,
    })
    expect(clauses(queries.at(-1)!)).toContainEqual({
      $or: [
        { [`memberSettledAt.${VIEWER}`]: { $exists: true } },
        { 'taskCompletion.members': VIEWER },
      ],
    })

    await getConversations(VIEWER, { teamId: TEAM, archived: 'exclude', lifecycle: 'snoozed' })
    expect(clauses(queries.at(-1)!)).toContainEqual({
      [`memberSnoozedUntil.${VIEWER}`]: { $gt: expect.any(Date) },
    })
  })

  test('search looks through settled and snoozed conversations too', async () => {
    await getConversations(VIEWER, {
      teamId: TEAM,
      archived: 'exclude',
      lifecycle: 'active',
      search: 'report',
    })
    const query = queries.at(-1)!

    expect(JSON.stringify(query)).not.toContain('memberSettledAt')
    expect(query.$or).toBeArray()
  })
})
