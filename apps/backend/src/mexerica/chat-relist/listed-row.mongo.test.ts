// Runs when TEST_MONGODB_URI is set, on a replica set (change streams need one).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { archiveUpdate } from '@/lib/agent/db/archive'
import { bumpConversationActivity } from '@/lib/agent/db/read-state'
import { onConversationChange } from '@/lib/agent/conversation-changes'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { setConversationLifecycle } from '@/mexerica/conversation-lifecycle/store'

import type { AgentConversation } from '@/lib/agent/db/shared'

const teamId = 'listed-row-team'
const sessionId = 'listed-row-chat'

describe.skipIf(!process.env.TEST_MONGODB_URI)('a listed row changed, on the change stream', () => {
  beforeAll(async () => {
    if (!process.env.MONGODB_DB?.includes('test')) throw new Error('Set MONGODB_DB to a test name')
    await connectDb()
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test('a rename, a settle, an archive, a restore and the end of a turn are told', async () => {
    const heard: (string | undefined)[] = []
    const stop = onConversationChange(teamId, (change) => heard.push(change.listedRow))
    const row = { sessionId, userId: 'u', teamId, title: 'x' } as unknown as AgentConversation

    // The first insert the stream hears says that it is open.
    while (!heard.length) {
      await agentConversations().deleteMany({ teamId })
      await agentConversations().insertOne({ ...row })
      await Bun.sleep(200)
    }
    await Bun.sleep(300)
    heard.length = 0
    const update = (change: Parameters<ReturnType<typeof agentConversations>['updateOne']>[1]) =>
      agentConversations().updateOne({ sessionId }, change)

    await update({ $set: { messageCount: 3 } })
    await update({ $set: { title: 'y' } })
    await setConversationLifecycle(sessionId, 'u', { state: 'settled' })
    await setConversationLifecycle(sessionId, 'u', { state: 'active' })
    await update(archiveUpdate(new Date(), { source: 'auto_archive' }))
    await update({ $unset: { archivedAt: '' } })
    await bumpConversationActivity(sessionId, 'u')
    // Heard by nobody: no field a client shows.
    await update({ $set: { archiveRestoredAt: new Date() } })
    await Bun.sleep(500)
    stop()
    expect(heard).toEqual([
      undefined,
      'changed',
      'changed',
      'changed',
      'changed',
      'restored',
      'activity',
    ])
  }, 15_000)
})
