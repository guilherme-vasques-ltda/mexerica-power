// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { runWithHiddenSessions } from '@/lib/identity/token-team-scope'
import { settings } from '@/mexerica/memory-control/settings'

import {
  createMemoryRecord,
  getMemoryRecord,
  searchMemoryRecords,
  setupTeamMemoryIndexes,
} from './store'
import { hasPersonalRecall, personalRecall } from './store/personal-recall'
import { agentMemories, memoryTextHash } from './store/shared'
import { createSaveMemoryTool } from './tools-save'

import type { AgentMemoryRecord } from './types'

const userId = crypto.randomUUID()
const teamId = crypto.randomUUID()
const ordinary = crypto.randomUUID()
const reserved = crypto.randomUUID()
const original = 'Prefiro reuniões na sexta'
const correction = 'Prefiro reuniões na quinta'
const load = (id: string) => getMemoryRecord(id, userId, teamId, ordinary)

async function seed(patch: Partial<AgentMemoryRecord> = {}) {
  const _id = new ObjectId()

  await agentMemories().insertOne({
    _id,
    teamId,
    ownerUserId: userId,
    conversationId: ordinary,
    scope: 'personal',
    type: 'fact',
    source: 'auto_ingest',
    text: original,
    textHash: memoryTextHash(original),
    categories: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...patch,
  })

  return _id.toHexString()
}

const replace = (supersedes: string, text = correction, conversationId = ordinary) =>
  createSaveMemoryTool({ userId, teamId, conversationId }).execute(
    {
      scope: 'personal',
      label: 'Agenda',
      type: 'fact',
      title: 'Reuniões',
      keywords: ['reunião'],
      tags: [],
      text,
      supersedes,
    },
    { toolCallId: crypto.randomUUID(), messages: [], context: {} },
  ) as Promise<{ ok: boolean; memoryId?: string; error?: string; message?: string }>

describe.skipIf(!process.env.TEST_MONGODB_URI)('personal memory corrections on MongoDB', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await setupTeamMemoryIndexes()
    await agentConversations().insertOne({
      userId,
      teamId,
      sessionId: reserved,
      reservedFromBots: true,
      title: 'Reserved',
      firstMessage: 'hello',
      messageCount: 1,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      generalAccess: 'none',
    })
  })
  afterEach(async () => {
    await agentMemories().deleteMany({ teamId })
  })
  afterAll(async () => {
    await agentConversations().deleteOne({ sessionId: reserved })
    await settings().deleteMany({ teamId })
    await db().collection('mexerica_memory_writes').deleteMany({ teamId })
    await closeDb()
  })

  test('opening, searching and personal recall respect the same hidden conversations', async () => {
    const owner = { userId, teamId }
    const hidden = crypto.randomUUID()
    const profile = await seed({ conversationId: hidden, profileSlot: 0 })
    const relevant = await seed({
      conversationId: hidden,
      text: correction,
      textHash: memoryTextHash(correction),
      recallTerms: ['agenda'],
    })
    const search = () => searchMemoryRecords(userId, teamId, 'reuniões', 8, { sessionId: ordinary })
    const recall = () => personalRecall({ ...owner, query: 'agenda' })
    const selected = await recall()

    expect(selected.map((item) => item.id)).toEqual([profile, relevant])
    expect(await hasPersonalRecall(owner, selected)).toBe(true)
    expect(await search()).toHaveLength(2)

    await runWithHiddenSessions(new Set([hidden]), async () => {
      expect(await load(profile)).toBeNull()
      expect(await load(relevant)).toBeNull()
      expect({
        hits: (await search()).length,
        included: (await recall()).map((row) => row.mode),
        enabled: await hasPersonalRecall(owner),
        reusable: await hasPersonalRecall(owner, selected),
      }).toEqual({ hits: 0, included: [], enabled: false, reusable: false })

      const shared = await seed({ scope: 'team', ownerUserId: null, conversationId: hidden })

      expect(await load(shared)).toMatchObject({ scope: 'team' })
      expect((await search()).map((row) => row._id.toHexString())).toEqual([shared])
    })
    expect(await recall()).toEqual(selected)
  })

  test('neither an id nor an identical replacement may select a source reserved after saving', async () => {
    const old = await seed()
    const hidden = await seed({
      conversationId: reserved,
      text: correction,
      textHash: memoryTextHash(correction),
    })

    expect(await load(hidden)).toBeNull()
    expect(await replace(hidden, 'Reuniões na terça')).toMatchObject({ ok: false })
    expect(await replace(old)).toMatchObject({ ok: false })
    expect(await load(old)).toMatchObject({ text: original })
    expect(await agentMemories().countDocuments({ teamId, disabledAt: { $exists: false } })).toBe(2)
  })

  test('a hidden source cannot supply a removal reason or a correction target', async () => {
    const old = await seed()
    const hidden = await seed({
      conversationId: 'hidden',
      text: correction,
      textHash: memoryTextHash(correction),
      disabledAt: new Date(),
      disabledReason: 'private reason',
    })

    await runWithHiddenSessions(new Set(['hidden']), async () => {
      const result = await replace(old)

      expect(result.ok).toBe(false)
      expect(result.error).not.toContain('private reason')
      await agentMemories().updateOne({ _id: new ObjectId(hidden) }, { $unset: { disabledAt: '' } })
      expect(await replace(hidden, 'Reuniões na terça')).toMatchObject({ ok: false })
    })
  })

  test('the store refuses owner-approved and human-written revisions', async () => {
    for (const origin of ['review', 'human'] as const) {
      const supersedes = await seed({ origin })

      const result = await createMemoryRecord({
        scope: 'personal',
        ownerUserId: userId,
        teamId,
        conversationId: ordinary,
        source: 'save_memory',
        type: 'fact',
        text: correction,
        supersedes,
      })

      expect(result).toMatchObject({ ok: false })
      expect(await load(supersedes)).toMatchObject({ text: original })
    }
  })

  test('reusing the correction retires the old fact and reports the change', async () => {
    const old = await seed()
    const current = await seed({ text: correction, textHash: memoryTextHash(correction) })
    const result = await replace(old)

    expect(result).toMatchObject({ ok: true, memoryId: current })
    expect(await load(old)).toBeNull()
    expect(await agentMemories().countDocuments({ teamId })).toBe(2)
    expect(result.message).toMatch(/replaced/iu)
    expect((await replace(current.toUpperCase())).message).toContain('nothing new')
  })

  test('two simultaneous corrections of an automatic record leave one live result', async () => {
    const old = await seed()
    const results = await Promise.all([replace(old), replace(old, 'Reuniões na terça')])
    const winners = results.filter((r) => r.ok)

    expect(winners).toHaveLength(1)
    expect(await load(old)).toBeNull()
    expect((await load(winners[0]!.memoryId!))?.source).toBe('save_memory')
    expect(await agentMemories().countDocuments({ teamId })).toBe(2)
  })
})
