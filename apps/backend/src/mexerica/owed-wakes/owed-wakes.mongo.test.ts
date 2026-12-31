// MEP-2656: a server that dies after storing a post and before waking its Agents leaves the wake
// owed; another server delivers it, once. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { markChannelRead } from '@/lib/agent/db/channel-cursor'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useChannelChat } from '@/lib/test/doubles/channel-chat'

import { GRACE_MS, owedTo, owedWakes, oweWakes, setupOwedWakes } from './store'
import { sweepOwedWakes } from './sweep'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const CHANNEL = `${TEAM}-channel`
const ANA = `${TEAM}-ana`
const BIA = `${TEAM}-bia`
const POST = 'post-1'
const woken: string[] = []
let dies = false
let busy = false

useChannelChat({
  notifyAgent: async (_channel, sessionId) => {
    woken.push(sessionId)
    if (dies) throw new Error('server gone')

    return true
  },
})

useAgentRunStore({
  getActiveAgentRunForSession: async () =>
    busy ? { streamId: 's', startedAt: '', actorUserId: OWNER, channelIds: [] } : null,
})

const chat = (sessionId: string, more = {}) => ({
  sessionId,
  teamId: TEAM,
  userId: OWNER,
  title: 'chat',
  lastActiveAt: new Date(),
  createdAt: new Date(),
  ...more,
})
const store = () =>
  agentMessages().insertOne({
    sessionId: CHANNEL,
    userId: OWNER,
    messageId: POST,
    index: 1,
    role: 'user',
    parts: [{ type: 'text', text: 'Anyone there?' }],
    metadata: {
      version: 1,
      source: 'nuphos',
      sender: { type: 'user', id: OWNER, displayName: 'Ada' },
      sentAt: new Date().toISOString(),
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
const owe = (ago = GRACE_MS + 1_000) =>
  oweWakes({ teamId: TEAM, channelId: CHANNEL, postId: POST }, new Date(Date.now() - ago))
/** The next pass, once the row is due again. */
const later = async () => {
  await owedWakes().updateMany({ teamId: TEAM }, { $set: { nextAt: new Date(0) } })
  await sweepOwedWakes()
}
const open = () => owedWakes().countDocuments({ teamId: TEAM })

describe.skipIf(!process.env.TEST_MONGODB_URI)('a post whose server died', () => {
  beforeAll(async () => {
    await connectDb()
    await setupOwedWakes()
  })
  beforeEach(async () => {
    woken.length = 0
    dies = false
    busy = false
    await owedWakes().deleteMany({ teamId: TEAM })
    await agentMessages().deleteMany({ sessionId: CHANNEL })
    await agentConversations().deleteMany({ teamId: TEAM })
    await agentConversations().insertMany([
      chat(ANA),
      chat(BIA),
      chat(CHANNEL, { kind: 'channel', agentSessionIds: [ANA, BIA], messageCount: 2 }),
    ] as never)
  })
  afterAll(async () => {
    await owedWakes().deleteMany({ teamId: TEAM })
    await agentMessages().deleteMany({ sessionId: CHANNEL })
    await agentConversations().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('wakes every Agent of it, and is settled once they read it', async () => {
    await owe()
    await store()
    await sweepOwedWakes()
    expect(woken).toHaveLength(2)
    expect(new Set(woken)).toEqual(new Set([ANA, BIA]))
    expect(await open()).toBe(1)

    await markChannelRead(CHANNEL, ANA, 1)
    await markChannelRead(CHANNEL, BIA, 1)
    await later()
    expect(woken).toHaveLength(2)
    expect(await open()).toBe(0)
  })

  test('wakes nobody while the server that took it may still be at it', async () => {
    await owe(0)
    await store()
    await sweepOwedWakes()
    expect(woken).toEqual([])
  })

  test('wakes only who it was for, and not who already read it', async () => {
    await owe()
    await store()
    await owedTo(CHANNEL, POST, [ANA])
    await sweepOwedWakes()
    expect(woken).toEqual([ANA])

    await markChannelRead(CHANNEL, ANA, 1)
    await later()
    expect(woken).toEqual([ANA])
    expect(await open()).toBe(0)
  })

  test('two servers sweeping at once wake it once', async () => {
    await owe()
    await store()
    await owedTo(CHANNEL, POST, [ANA])
    await Promise.all([sweepOwedWakes(), sweepOwedWakes(), sweepOwedWakes()])
    expect(woken).toEqual([ANA])
  })

  test('a wake that keeps failing ends in a line in the chat', async () => {
    dies = true
    await owe()
    await store()
    await owedTo(CHANNEL, POST, [ANA])
    for (let i = 0; i < 6; i++) await later()
    expect(woken).toHaveLength(3)
    expect(await open()).toBe(0)
    const channel = await agentConversations().findOne({ sessionId: CHANNEL })

    expect(channel?.timelineEvents).toMatchObject([{ kind: 'agent_reply_failed', agentId: ANA }])
  })

  test('one that waits long is looked at less, so those just lost come first', async () => {
    busy = true
    await owe(3_600_000)
    await store()
    await owedTo(CHANNEL, POST, [ANA])
    await sweepOwedWakes()
    expect(woken).toEqual([])
    const row = await owedWakes().findOne({ teamId: TEAM })

    expect(row!.nextAt.getTime() - Date.now()).toBeGreaterThan(500_000)
  })

  test('a guest is not asked twice: its turn runs where this cannot see it', async () => {
    await agentConversations().updateOne({ sessionId: CHANNEL }, { $set: { guestAgentIds: [ANA] } })
    await owe()
    await store()
    await owedTo(CHANNEL, POST, [ANA])
    await sweepOwedWakes()
    expect(woken).toEqual([])
    expect(await open()).toBe(0)
  })

  test('a post never stored is waited for, then forgotten', async () => {
    await owe()
    await sweepOwedWakes()
    expect(await open()).toBe(1)
    await owedWakes().updateMany({ teamId: TEAM }, { $set: { at: new Date(Date.now() - 600_000) } })
    await later()
    expect(woken).toEqual([])
    expect(await open()).toBe(0)
  })
})
