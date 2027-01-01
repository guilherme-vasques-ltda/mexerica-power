// Two Agents asked the same thing in a channel, through the real channel_post and MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { channelToolModule } from '@/lib/claude-code-preview/preview-tools/channels'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const TEAM = new ObjectId().toHexString()
const OWNER = 'owner-user'
const CHANNEL = randomUUID()
const NINA = randomUUID()
const DAVI = randomUUID()
const SEEDED = { sessionId: { $in: [CHANNEL, NINA, DAVI] } }

useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })

async function seed(sessionId: string, extra: Partial<AgentConversation> = {}) {
  await agentConversations().insertOne({
    sessionId,
    userId: OWNER,
    teamId: TEAM,
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  })
}

/** A person's post, which both Agents were shown as they were woken. */
async function ask(text: string, extra: object = {}) {
  const channel = (await agentConversations().findOne({ sessionId: CHANNEL }))!
  const index = channel.messageCount

  await agentMessages().insertOne({
    sessionId: CHANNEL,
    userId: OWNER,
    index,
    messageId: randomUUID(),
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: OWNER, displayName: 'Olive' },
      source: 'nuphos',
      sentAt: new Date().toISOString(),
      ...extra,
    },
  } as never)
  await agentConversations().updateOne(
    { sessionId: CHANNEL },
    { $set: { messageCount: index + 1, agentReadIndex: { [NINA]: index, [DAVI]: index } } },
  )
}

async function post(agentId: string, text: string, extra: object = {}) {
  const ctx = { userId: OWNER, teamId: TEAM, sessionId: agentId } as PreviewToolContext
  const result = await channelToolModule().handlers(ctx).channel_post!({
    label: 'Answering',
    channelId: CHANNEL,
    text,
    ...extra,
  })

  return result.structuredContent as { posted: boolean; messages?: { text: string }[] }
}

const said = async () =>
  (await agentMessages().find({ sessionId: CHANNEL }).sort({ index: 1 }).toArray()).map(
    (message) => (message.parts as { text?: string }[])[0]?.text,
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('two Agents answering one question', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await agentMessages().deleteMany(SEEDED)
    await agentConversations().deleteMany(SEEDED)
    await closeDb()
  })
  beforeEach(async () => {
    await agentMessages().deleteMany(SEEDED)
    await agentConversations().deleteMany(SEEDED)
    await seed(CHANNEL, { kind: 'channel', group: true, agentSessionIds: [NINA, DAVI] })
    await seed(NINA, { avatar: '07-ada' })
    await seed(DAVI, { avatar: '07-ada' })
  })

  test('the second is shown the first answer instead of repeating it, then may add to it', async () => {
    await ask('How much is it?')
    expect(await post(NINA, '1,206')).toMatchObject({ posted: true })
    const late = await post(DAVI, 'It is 1,206')

    expect(late.posted).toBe(false)
    expect(late.messages?.map((message) => message.text).join()).toContain('1,206')
    expect(await said()).toEqual(['How much is it?', '1,206'])
    expect(await post(DAVI, 'Delivery is not in it')).toMatchObject({ posted: true })
    expect(await said()).toEqual(['How much is it?', '1,206', 'Delivery is not in it'])
  })

  test('of two that post at the same instant, one is heard', async () => {
    for (let round = 0; round < 5; round++) {
      await ask(`Question ${String(round)}`)
      const both = await Promise.all([post(NINA, 'Same'), post(DAVI, 'Same')])

      expect(both.filter((result) => result.posted)).toHaveLength(1)
    }
    expect((await said()).filter((text) => text === 'Same')).toHaveLength(5)
  })

  test('an Agent called by name answers, whoever answered before', async () => {
    await ask('Both of you?', {
      botMentions: [
        { id: NINA, mode: 'wake' },
        { id: DAVI, mode: 'wake' },
      ],
    })
    expect(await post(NINA, 'Yes')).toMatchObject({ posted: true })
    expect(await post(DAVI, 'Yes')).toMatchObject({ posted: true })
  })

  test('the rest of an answer already begun goes out', async () => {
    await ask('What is left?')
    expect(await post(NINA, 'The labels')).toMatchObject({ posted: true })
    await post(DAVI, 'The labels')
    await post(DAVI, 'And the boxes')
    expect(await post(NINA, 'I start on them now')).toMatchObject({ posted: true })
  })

  test('a post with an object of its own goes out', async () => {
    await ask('Is it written down?')
    await post(NINA, 'Yes')
    expect(
      await post(DAVI, 'Here it is', {
        refs: [{ kind: 'todo', id: new ObjectId().toHexString() }],
      }),
    ).toMatchObject({ posted: true })
  })
})
