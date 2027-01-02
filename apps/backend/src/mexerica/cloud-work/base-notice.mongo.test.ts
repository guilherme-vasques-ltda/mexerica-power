import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { agentConversations, getConversationMessages } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'

import { tellBaseAtRisk } from './base-notice'
import { baseWork } from './base-work'
import { cloudWorkRuntime } from './device'

const FROM = new Date('2026-12-24T12:00:00Z')

describe.skipIf(!process.env.TEST_MONGODB_URI)('the notice about a base with MongoDB', () => {
  let person = { teamId: '', userId: '' }

  const task = async (runtimeId: string, minute: number) => {
    const sessionId = randomUUID()
    const at = new Date(Date.UTC(2026, 11, 10, 8, minute))

    await agentConversations().insertOne({
      sessionId,
      ...person,
      title: 'Task',
      messages: [],
      runtimeId,
      createdAt: at,
      updatedAt: at,
      lastActiveAt: at,
    } as never)

    return sessionId
  }
  const toldIn = async (sessionId: string) =>
    JSON.stringify(await getConversationMessages(sessionId, person.userId)).includes(
      'December 24, 2026',
    )

  beforeAll(async () => {
    await connectDb()
  })
  beforeEach(() => {
    person = { teamId: `team-${randomUUID()}`, userId: `user-${randomUUID()}` }
  })
  afterAll(async () => {
    await closeDb()
  })

  test('goes to the last Task there, not to a newer one elsewhere', async () => {
    const there = await task(cloudWorkRuntime({ ...person, workId: baseWork(person.userId) }), 1)
    const elsewhere = await task('local_other', 2)

    await tellBaseAtRisk({ ...person, key: 'k', from: FROM })
    expect(await toldIn(there)).toBe(true)
    expect(await toldIn(elsewhere)).toBe(false)
  })

  test('goes to their last Task once all of them moved away, as the files are still there', async () => {
    const moved = await task('local_other', 1)

    await tellBaseAtRisk({ ...person, key: 'k', from: FROM })
    expect(await toldIn(moved)).toBe(true)
  })

  test('kept nowhere, it fails, so it is tried again', async () => {
    await expect(tellBaseAtRisk({ ...person, key: 'k', from: FROM })).rejects.toThrow()
  })
})
