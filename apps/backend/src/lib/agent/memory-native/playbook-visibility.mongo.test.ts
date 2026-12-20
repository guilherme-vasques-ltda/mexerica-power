// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { filterOwnedMemoryIds } from '@/lib/agent/memory-slots/attribution-store'
import { closeDb, connectDb } from '@/lib/db'
import { digest, settings } from '@/mexerica/memory-control/settings'

import { getMemoryItem, listMemoryItems } from './records-api'
import { searchTeamPlaybooks, setupTeamMemoryIndexes, teamMemories } from './store'
import { createMemoryGetTool } from './tools-get'

import type { AgentTeamMemory } from './types'

const userId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const scope = { teamId, scope: 'team' as const }
const key = digest(userId, teamId)
const book = (...sources: string[]): AgentTeamMemory => {
  const _id = new ObjectId()
  const at = new Date()

  return {
    _id,
    teamId,
    lineageId: _id.toHexString(),
    revision: 1,
    status: 'active',
    gene: {
      title: 'Calibration',
      triggerSignals: [],
      investigationPath: [],
      traps: [],
      doNotUseWhen: [],
    },
    capsules: sources.map((conversationId) => ({
      conversationId,
      authorUserId: userId,
      problem: 'Calibration',
      outcome: 'confirmed',
      observedAt: at,
      toolCallIds: [],
      actions: [],
      verification: [],
    })),
    createdAt: at,
    updatedAt: at,
    createdBy: userId,
    updatedBy: userId,
  }
}
const visible = book('allowed')
const ignored = book('allowed', 'ignore')
const temporary = book('temp')
const visibleId = visible._id.toHexString()
const ignoredId = ignored._id.toHexString()
const temporaryId = temporary._id.toHexString()
const ids = [visibleId, ignoredId, temporaryId]

function lookup(input: { query: string } | { memoryId: string }, conversationId = 'current') {
  const tool = createMemoryGetTool({ userId, teamId, conversationId })

  return tool.execute!(
    { label: 'lookup', ...input },
    { toolCallId: 'test', messages: [], context: {} },
  )
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Playbook source privacy', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await setupTeamMemoryIndexes()
    await settings().insertOne({
      _id: key,
      userId,
      teamId,
      paused: false,
      ignoredSources: ['ignore'],
      temporaryTasks: ['temp'],
      revision: 1,
      reviewEnabled: false,
    })
    await teamMemories().insertMany([visible, ignored, temporary])
  }, 25000)

  afterAll(async () => {
    await teamMemories().deleteMany({ teamId })
    await settings().deleteOne({ _id: key })
    await closeDb()
  })

  test('memory_get excludes a Playbook if any capsule comes from an excluded task', async () => {
    expect(await lookup({ memoryId: ignoredId })).toMatchObject({ ok: false })
    expect(await lookup({ memoryId: temporaryId })).toMatchObject({ ok: false })
    expect(await lookup({ memoryId: visibleId })).toMatchObject({ ok: true, kind: 'gene' })
    const hits = await searchTeamPlaybooks(teamId, 'Calibration', { userId })

    expect(hits.map((hit) => hit.memoryId)).toEqual([visibleId])
    expect(await lookup({ query: 'Calibration' })).toMatchObject({
      teamExperience: [{ memoryId: visibleId }],
    })
  })

  test('the team list, details and scorecard honor the same exclusions per viewer', async () => {
    const page = await listMemoryItems(userId, { ...scope, limit: 1 })

    expect(page.memories.map((item) => item.id)).toEqual([visibleId])
    expect(await getMemoryItem(userId, ignoredId, scope)).toBeNull()
    expect(await getMemoryItem(userId, temporaryId, scope)).toBeNull()
    expect(await getMemoryItem('teammate', ignoredId, scope)).toMatchObject({ id: ignoredId })
    expect(await filterOwnedMemoryIds(userId, teamId, ids)).toEqual([visibleId])
  })

  test('temporary turns and pause block agent retrieval but leave manual management available', async () => {
    expect(await lookup({ memoryId: visibleId }, 'temp')).toMatchObject({ ok: false })
    await settings().updateOne({ _id: key }, { $set: { paused: true } })
    try {
      expect(await lookup({ memoryId: visibleId })).toMatchObject({ ok: false })
      expect(await lookup({ query: 'Calibration' })).not.toHaveProperty('teamExperience')
      expect(await getMemoryItem(userId, visibleId, scope)).toMatchObject({ id: visibleId })
      expect(await filterOwnedMemoryIds(userId, teamId, ids)).toEqual([])
    } finally {
      await settings().updateOne({ _id: key }, { $set: { paused: false } })
    }
  })
})
