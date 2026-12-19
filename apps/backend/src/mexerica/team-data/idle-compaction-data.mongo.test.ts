// Deleting a team or an account takes its idle compactions with it. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'

import { enqueueIdleCompaction, idleCompactions } from '../idle-compaction/store'

import { IDLE_COMPACTION_TEAM_DATA } from './idle-compaction-data'

const [entry] = IDLE_COMPACTION_TEAM_DATA
const sessionId = `idle-erasure-test-${new ObjectId().toHexString()}`
const now = new Date()
const intent = (turnId: string, userId: string, teamId?: string) => ({
  sessionId,
  userId,
  teamId,
  turnId,
  source: 'loop' as const,
  sourceId: 'loop-1',
  compactAt: now,
  deadlineAt: now,
  expiresAt: now,
  nextScheduledRunAt: now,
  contextTokens: 150_000,
  ttlMs: 5 * 60_000,
  createdAt: now,
  updatedAt: now,
})
const turnsLeft = async () =>
  (await idleCompactions().find({ sessionId }).toArray())
    .map((doc) => doc.turnId)
    .sort((a, b) => a.localeCompare(b))

describe.skipIf(!process.env.TEST_MONGODB_URI)('idle compactions in the deletion registry', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await idleCompactions().deleteMany({ sessionId })
    await closeDb()
  })

  test('a team deletion takes only that team, in any letter case', async () => {
    const teamId = new ObjectId().toHexString()

    await enqueueIdleCompaction(intent('team', new ObjectId().toHexString(), teamId))
    await enqueueIdleCompaction(intent('other-team', new ObjectId().toHexString(), 'another'))
    await entry!.eraseTeam!(teamId.toUpperCase())

    expect(await turnsLeft()).toEqual(['other-team'])
  })

  test('an account deletion takes only that person', async () => {
    const userId = new ObjectId().toHexString()

    await enqueueIdleCompaction(intent('mine', userId))
    await enqueueIdleCompaction(intent('theirs', new ObjectId().toHexString()))
    await entry!.eraseAccount!(userId)

    expect(await turnsLeft()).toEqual(['other-team', 'theirs'])
  })
})
