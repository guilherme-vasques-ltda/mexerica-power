// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A chat row previews the chat's newest post, stored the way a Bot's posts are, against a
// real MongoDB: the unit test store ignores sort, so only here does the order count.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { serializeConversationList } from '@/routes/agent/conversations-list-view'

import { agentConversations, agentMessages, appendConversationMessages } from './db'
import { lastMessage } from './last-message'

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const channel = { sessionId: `${TEAM}-chat`, userId: OWNER, teamId: TEAM, kind: 'channel' }

const post = (text: string, sender: { type: 'user' | 'agent' | 'system'; id: string }) =>
  appendConversationMessages({
    ...channel,
    messages: [
      {
        id: new ObjectId().toHexString(),
        role: 'user',
        parts: [{ type: 'text', text }],
        metadata: {
          version: 1,
          sender: { ...sender, displayName: 'Bot' },
          source:
            sender.type === 'user'
              ? 'nuphos'
              : sender.type === 'agent'
                ? 'agent.thread'
                : 'agent.resource',
          sentAt: new Date().toISOString(),
        },
      },
    ],
  })

const said = (text: unknown) => ({ type: 'text', text })
const tool = { type: 'tool-bash', output: 'x'.repeat(1000) }
const from = (type: 'user' | 'agent' | 'system', id: string, displayName: string) => ({
  version: 1,
  sender: { type, id, displayName },
  source: type === 'user' ? 'nuphos' : type === 'agent' ? 'agent.thread' : 'agent.resource',
  ...(type === 'agent' ? { sourceSessionId: id } : {}),
  sentAt: new Date().toISOString(),
})

const BOT = `${TEAM}-bot`
// Each chat's messages, oldest first, as parts and who sent them.
const PAGE: Record<string, [parts: unknown[], metadata?: unknown][]> = {
  text: [[[said('Older')]], [[said('Checking.'), tool, said('**Done**, all green.')]]],
  long: [[[said('é😀'.repeat(400))]]],
  'file only': [[[said('Older')]], [[{ type: 'file', url: 'u' }]]],
  system: [[[said('Hello')]], [[said('Wake up')], from('system', 'channel:x', 'Channel')]],
  'tool only': [[[said('Working on it.')]], [[tool]]],
  'only tools': [[[tool]]],
  blank: [[[said('Older')]], [[said('  ')]]],
  'null text': [[[said('Older')]], [[said(null)]]],
  'no parts': [[[said('Older')]], [[]]],
  empty: [],
  person: [[[said('hi')], from('user', 'ann', 'Ann Lee')]],
  bot: [[[said('ok')], from('agent', BOT, 'Its old name')]],
  'deleted bot': [[[said('bye')], from('agent', 'gone', 'Gone Bot')]],
}

/** Every case as a 1:1 chat and as a group chat, each with another user's newer message. */
async function storePage() {
  const at = new Date()
  const rows = [undefined, 'channel'].flatMap((kind) =>
    Object.keys(PAGE).map((name) => ({
      sessionId: `${TEAM}-${kind ?? 'chat'}-${name}`,
      userId: OWNER,
      teamId: TEAM,
      ...(kind ? { kind } : {}),
      title: name,
      firstMessage: name,
      createdAt: at,
      lastActiveAt: at,
    })),
  )

  await agentConversations().insertMany([
    ...rows,
    { ...rows[0], sessionId: BOT, title: 'Account Manager' },
  ] as never)
  await agentMessages().insertMany(
    rows.flatMap((row) =>
      [...(PAGE[row.title] ?? []), [[said('Someone else')]] as const].map(
        ([parts, metadata], index, all) => ({
          sessionId: row.sessionId,
          userId: index === all.length - 1 ? 'another-user' : OWNER,
          messageId: `${row.sessionId}-${index}`,
          index,
          role: 'user',
          parts,
          ...(metadata ? { metadata } : {}),
          createdAt: at,
          updatedAt: at,
        }),
      ),
    ) as never,
  )

  return rows
}

/** What each row of a chat list shows as its last message, by session. */
async function listed(rows: Awaited<ReturnType<typeof storePage>>, viewerId: string) {
  const page = await serializeConversationList(rows, { id: viewerId } as never, TEAM)

  return Object.fromEntries(page.map((row) => [row.sessionId, row.lastMessage]))
}

/** The same, asked chat by chat. */
async function oneByOne(rows: Awaited<ReturnType<typeof storePage>>, viewerId: string) {
  return Object.fromEntries(
    await Promise.all(
      rows.map(async (row) => [
        row.sessionId,
        await lastMessage(row, viewerId).catch(() => undefined),
      ]),
    ),
  )
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('lastMessage', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({
      ...channel,
      title: '',
      firstMessage: 'New chat',
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
  })

  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: { $regex: `^${TEAM}-` } })
    await agentConversations().deleteMany({ teamId: TEAM })
    await closeDb()
  })

  test('a Bot that posts twice in one turn previews its second post', async () => {
    await post('First post', { type: 'agent', id: 'bot' })
    await post('Second post', { type: 'agent', id: 'bot' })
    // The turn goes on: a wake-up from the channel is not something anyone said.
    await post('New messages in a Nuphos channel', { type: 'system', id: 'channel:x' })

    expect(await lastMessage(channel, 'bot')).toEqual({ text: 'Second post' })
  })

  // The Bot widgets show a 1:1 chat's preview as the Bot's post unless it is `mine` (#6570).
  test("a Bot's channel post after the viewer's message previews the Bot's, and a follow-up is the viewer's", async () => {
    await post('Can you check the build?', { type: 'user', id: 'viewer' })
    await post('The build is green.', { type: 'agent', id: 'bot' })

    expect(await lastMessage(channel, 'viewer')).toEqual({ text: 'The build is green.' })

    await post('Thanks!', { type: 'user', id: 'viewer' })

    expect(await lastMessage(channel, 'viewer')).toEqual({ text: 'Thanks!', mine: true })
  })

  test('only the deadline message ID puts a system record in the preview', async () => {
    await appendConversationMessages({
      ...channel,
      messages: (
        [
          ['workflow-confirmation-deadline:test:notice', 'nuphos:chat', 'Confirmation expired'],
          ['another-record', 'nuphos:chat', 'Changed the chat title'],
          ['not-a-deadline', 'mexerica:workflow:confirmation-deadline', 'Not a deadline notice'],
        ] as const
      ).map(([id, senderId, text]) => ({
        id,
        role: 'user',
        parts: [said(text)],
        metadata: {
          version: 1,
          sender: { type: 'system', id: senderId, displayName: 'Mexerica' },
          source: 'agent.resource',
          sentAt: new Date().toISOString(),
        },
      })),
    })

    expect(await lastMessage(channel, OWNER)).toEqual({
      text: 'Confirmation expired',
      from: 'Mexerica',
    })
  })

  test('a chat list reads the previews of its page together, each as its chat alone reads', async () => {
    const rows = await storePage()

    for (const viewerId of [OWNER, 'ann', BOT]) {
      const expected = await oneByOne(rows, viewerId)
      const find = spyOn(Collection.prototype, 'find')
      const previews = await listed(rows, viewerId)
      // A preview's own read: a group chat's faces also read its messages, not by their parts.
      const reads = find.mock.calls.filter(([filter]) => filter && 'parts.type' in filter).length

      find.mockRestore()
      expect(previews).toEqual(expected)
      expect(reads).toBe(0)
    }

    const previews = await listed(rows, OWNER)

    expect(JSON.stringify(previews)).not.toContain('Someone else')
    expect(previews[`${TEAM}-chat-text`]).toEqual({ text: 'Done, all green.' })
    expect(previews[`${TEAM}-chat-file only`]).toEqual({ text: '' })
    expect(previews[`${TEAM}-chat-empty`]).toBeUndefined()
    expect(previews[`${TEAM}-channel-person`]).toEqual({ text: 'hi', from: 'Ann' })
    expect(previews[`${TEAM}-channel-bot`]).toEqual({ text: 'ok', from: 'Account Manager' })

    // Text no query can cut short fails the read of the page, and may cost only its own chat.
    const broken = `${TEAM}-chat-text`

    await agentMessages().insertOne({
      sessionId: broken,
      userId: OWNER,
      messageId: `${broken}-broken`,
      index: 50,
      role: 'user',
      parts: [said({ not: 'text' })],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)

    expect(await listed(rows, OWNER)).toEqual({ ...previews, [broken]: undefined })

    // Once its newest messages are deleted, a chat shows the one before them.
    await agentMessages().deleteMany({ sessionId: broken, userId: OWNER, index: { $gt: 0 } })
    expect(await listed(rows, OWNER)).toEqual({ ...previews, [broken]: { text: 'Older' } })
  })
})
