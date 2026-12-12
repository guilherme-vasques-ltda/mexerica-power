// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { digest, settings, updatePreferences } from '@/mexerica/memory-control/settings'

import { teamMemories, teamMemoryProposals } from './store'
import { savePlaybook } from './store/publication'

describe.skipIf(!process.env.TEST_MONGODB_URI)('Playbook publication at the write boundary', () => {
  const userId = crypto.randomUUID()
  const teamId = crypto.randomUUID()
  const conversationId = crypto.randomUUID()
  const owner = { teamId, userId }
  const input = {
    ...owner,
    conversationId,
    playbook: {
      title: 'Check translations',
      triggerSignals: ['locale'],
      investigationPath: [{ action: 'Open screen', check: 'Labels translated' }],
      traps: [],
      doNotUseWhen: [],
    },
    caseRecord: {
      outcome: 'confirmed' as const,
      problem: 'Locale mismatch',
      actions: ['Open screen'],
      verification: ['Labels translated'],
      conversationId,
      toolCallIds: [],
      authorUserId: userId,
      observedAt: new Date(),
    },
  }
  const publish = () => savePlaybook(input)

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
  })
  afterAll(async () => {
    await teamMemories().deleteMany({ teamId })
    await teamMemoryProposals().deleteMany({ teamId })
    await settings().deleteMany({ teamId })
    await closeDb()
  })
  test('a pause after tool admission prevents both the stored draft and publication', async () => {
    await updatePreferences(owner, { revision: 0, paused: true })
    expect((await publish()).ok).toBe(false)
    expect(await teamMemories().countDocuments({ teamId })).toBe(0)
    expect(await teamMemoryProposals().countDocuments({ teamId })).toBe(0)
  })
  test('excluded sources stay blocked after unpausing, and valid retries publish once', async () => {
    await settings().updateOne(
      { _id: digest(userId, teamId) },
      { $set: { paused: false, temporaryTasks: [conversationId] } },
    )
    expect((await publish()).ok).toBe(false)
    await settings().updateOne({ _id: digest(userId, teamId) }, { $set: { temporaryTasks: [] } })
    const [a, b] = await Promise.all([publish(), publish()])

    expect(a.ok && b.ok && a.memoryId === b.memoryId).toBe(true)
    expect(await teamMemories().countDocuments({ teamId })).toBe(1)
  }, 30000)
})
