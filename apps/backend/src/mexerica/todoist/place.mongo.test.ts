import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentMessages } from '@/lib/agent/db/shared'
import * as admission from '@/lib/agent/run-admission'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'
import { closeDb } from '@/lib/db'

import { BOT, open, otherId, reset, restore, teamId, userId } from './harness.fixture'
import { turnPlace } from './place'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const DM = 'todoist-dm'
const ROOM = 'todoist-room'
const WORK = 'todoist-work'
const trigger = new ObjectId()
const all = [BOT, DM, ROOM, WORK]
const spies: { mockRestore(): void }[] = []
let channels: string[]

/** The turn as the server stamps it on the conversation, and as a tool then sees it. */
async function turn(
  sessionId: string,
  origin: 'user' | 'trigger',
  more: { channels?: string[]; scheduled?: boolean; ctx?: object } = {},
) {
  channels = more.channels ?? []
  await agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        claudeCodePreviewContext: {
          activeTurnKey: 'turn',
          activeTurnOrigin: origin,
          ...(more.scheduled && { activeScheduledTriggerId: trigger.toHexString() }),
        },
      } as never,
    },
  )

  return turnPlace({
    userId,
    teamId,
    sessionId,
    turnKey: 'turn',
    turnOrigin: origin,
    turnHuman: origin === 'user',
    // Every Bot's turn carries a role; only a Work in the app has none.
    ...(sessionId === BOT && { bergaRole: 'member' }),
    ...more.ctx,
  } as unknown as PreviewToolContext)
}

const post = (sender: object, index: number) =>
  agentMessages().insertOne({ sessionId: DM, userId, index, metadata: { sender } } as never)

// The real reading of where a turn is answered, on real Mongo: only the running turn is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('where a Bot may use Todoist', () => {
  beforeAll(() => open(process.env.TEST_MONGODB_URI))
  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: all } })
    await agentMessages().deleteMany({ sessionId: DM })
    await agentTriggers().deleteOne({ _id: trigger })
    restore()
    await closeDb()
  })
  beforeEach(async () => {
    await reset()
    await agentMessages().deleteMany({ sessionId: DM })
    await agentTriggers().deleteOne({ _id: trigger })
    await agentConversations().deleteMany({ sessionId: { $in: [DM, ROOM, WORK] } })
    const room = { userId, teamId, kind: 'channel', agentSessionIds: [BOT], generalAccess: 'none' }

    await agentConversations().insertMany([
      { ...room, sessionId: DM },
      { ...room, sessionId: ROOM, participantIds: [otherId] },
      { sessionId: WORK, userId, teamId, generalAccess: 'none', metadata: { source: 'app' } },
    ] as never)
    await agentTriggers().insertOne({
      _id: trigger,
      teamId,
      userId,
      targetSessionId: BOT,
      triggerType: 'cron',
      enabled: true,
    } as never)
    spies.push(
      spyOn(admission, 'activeRunForSession').mockImplementation(
        async () =>
          ({ streamId: 's', actorUserId: userId, startedAt: '', channelIds: channels }) as never,
      ),
      spyOn(admission, 'runChannels').mockImplementation(async () => channels),
    )
  })
  afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore()
  })

  test('the person’s private chat with the Bot, whose posts wake it', async () => {
    await post({ id: userId, displayName: 'Ana' }, 1)
    expect(await turn(BOT, 'trigger', { channels: [DM] })).toBe('chat')
  })

  test('a Work the person writes in', async () => {
    expect(await turn(WORK, 'user')).toBe('chat')
  })

  test('their schedules, where nobody is there to answer', async () => {
    await post({ id: `${TRIGGER_SENDER_PREFIX}1`, displayName: 'Toda manhã' }, 1)
    expect(await turn(BOT, 'trigger', { channels: [DM] })).toBe('schedule')
    expect(await turn(BOT, 'trigger', { scheduled: true })).toBe('schedule')
  })

  test('never a channel others are in, a webhook, Slack or another person’s turn', async () => {
    expect(await turn(BOT, 'trigger', { channels: [ROOM] })).toBeNull()
    expect(await turn(BOT, 'trigger', { channels: [DM, ROOM] })).toBeNull()
    expect(await turn(BOT, 'trigger')).toBeNull()
    expect(
      await turn(BOT, 'trigger', { channels: [DM], ctx: { slackThread: { channel: 'c' } } }),
    ).toBeNull()
    expect(
      await turn(BOT, 'user', { ctx: { userId: otherId, conversationOwnerUserId: userId } }),
    ).toBeNull()
  })

  test('never a Work shared with others, or a turn that already ended', async () => {
    await agentConversations().updateOne(
      { sessionId: WORK },
      { $set: { participantIds: [otherId] } },
    )
    expect(await turn(WORK, 'user')).toBeNull()
    expect(await turn(BOT, 'trigger', { channels: [DM], ctx: { turnKey: 'old' } })).toBeNull()
  })
})
