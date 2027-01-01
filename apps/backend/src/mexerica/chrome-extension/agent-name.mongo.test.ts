// The side panel names the Agent at work in each tab, against a real MongoDB. Runs when
// TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import {
  attachExtensionStream,
  clearExtensionHubForTests,
  registerExtensionLink,
  resolveExtensionCallResult,
} from './hub'
import { chromeExtensionToolModule } from './tool-module'

const [teamId, userId] = [new ObjectId().toHexString(), new ObjectId().toHexString()]
const linkId = '11111111-1111-4111-8111-111111111111'

describe.skipIf(!process.env.TEST_MONGODB_URI)('the Agent named in the side panel', () => {
  beforeAll(connectDb)

  afterAll(async () => {
    clearExtensionHubForTests()
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test('is the one of the conversation, and the product without a title', async () => {
    const names: string[] = []
    const base = { teamId, userId, firstMessage: '', messageCount: 0, createdAt: new Date() }

    await agentConversations().insertMany([
      { ...base, sessionId: `sales-${teamId}`, title: 'Sales' },
      { ...base, sessionId: `untitled-${teamId}`, title: ' ' },
    ] as never)
    registerExtensionLink(userId, {
      linkId,
      teamId,
      driverMode: 'auto',
      backgroundMode: 'tab-group',
    })
    attachExtensionStream(userId, linkId, {
      send: (event) => {
        if (event.type !== 'call') return
        names.push(event.agentName)
        queueMicrotask(() => resolveExtensionCallResult(userId, linkId, event.callId, { ok: true }))
      },
      close: () => {},
    })
    for (const sessionId of [`sales-${teamId}`, `untitled-${teamId}`]) {
      const ctx = { userId, teamId, sessionId, locale: 'en' }

      await chromeExtensionToolModule(ctx).handlers(ctx).chrome_extension!({ op: 'look' })
    }
    expect(names).toEqual(['Sales', 'Mexerica'])
  })
})
