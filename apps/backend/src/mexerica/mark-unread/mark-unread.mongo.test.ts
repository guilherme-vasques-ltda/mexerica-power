import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import {
  bumpConversationActivity,
  countUnreadConversations,
  markConversationRead,
} from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { markableUnread, markConversationUnread } from './service'

const teamId = randomUUID()
const owner = randomUUID()
const member = randomUUID()
const id = (name: string) => `${teamId}-${name}`
const seed = (name: string, fields = {}) =>
  agentConversations().insertOne({
    sessionId: id(name),
    teamId,
    userId: owner,
    watcherIds: [owner],
    title: name,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...fields,
  } as never)
const message = (name: string, messageId: string) =>
  agentMessages().insertOne({
    sessionId: id(name),
    userId: owner,
    messageId,
    index: 0,
    role: 'assistant',
    parts: [],
    createdAt: new Date(),
  } as never)
const read = (name: string, seq: number, version?: number, userId = owner) =>
  markConversationRead(id(name), userId, teamId, seq, version)
const mark = (name: string, messageId?: string, userId = owner) =>
  markConversationUnread(id(name), userId, teamId, messageId)
const refused = (code: string) => expect.objectContaining({ code })

describe.skipIf(!process.env.TEST_MONGODB_URI)('marking a conversation unread', () => {
  beforeAll(() => connectDb())
  beforeEach(async () => {
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId: { $regex: `^${teamId}` } })
    await seed('task', { activitySeq: 3, readSeq: 3 })
    await message('task', 'reply')
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId: { $regex: `^${teamId}` } })
    await closeDb()
  })

  test('mark, read, mark again: each mark is newer, and the read ends it', async () => {
    expect(await mark('task', 'reply')).toEqual({
      activitySeq: 3,
      readSeq: 2,
      unread: true,
      readMarkVersion: 1,
      unreadFromMessageId: 'reply',
    })
    expect(await countUnreadConversations(owner, teamId)).toBe(1)
    expect(await read('task', 3, 1)).toEqual({
      activitySeq: 3,
      readSeq: 3,
      unread: false,
      readMarkVersion: 1,
    })
    expect(await countUnreadConversations(owner, teamId)).toBe(0)
    // Without a reply, nothing of the earlier mark comes back.
    expect(await mark('task')).toEqual({
      activitySeq: 3,
      readSeq: 2,
      unread: true,
      readMarkVersion: 2,
    })
  })

  test("a late read from a device that did not know the mark doesn't clear it", async () => {
    await mark('task', 'reply')
    expect(await read('task', 3, 0)).toMatchObject({ readSeq: 2, readMarkVersion: 1 })
    await mark('task', 'reply')
    expect(await read('task', 3, 1)).toMatchObject({ unread: true, readMarkVersion: 2 })
  })

  test('an app that names no version reads as before, and never moves the marker back', async () => {
    await mark('task', 'reply')
    expect(await read('task', 3)).toMatchObject({ readSeq: 3, unread: false })
    expect(await read('task', 1)).toMatchObject({ readSeq: 3 })
    expect(await read('task', 1, 1)).toMatchObject({ readSeq: 3 })
  })

  test('two marks at once both count, and a turn that ends meanwhile stays unread', async () => {
    await Promise.all([
      mark('task', 'reply'),
      bumpConversationActivity(id('task'), owner),
      mark('task'),
    ])
    const state = await read('task', 0, 9)

    expect(state).toMatchObject({ activitySeq: 4, unread: true, readMarkVersion: 2 })
    expect(state!.readSeq).toBeLessThan(4)
  })

  test('a conversation further behind stays where it was', async () => {
    await seed('behind', { activitySeq: 9, readSeq: 4 })
    expect(await mark('behind')).toMatchObject({ readSeq: 4, unread: true })
  })

  test('in a channel only the person who marked it has it unread', async () => {
    await seed('chat', { kind: 'channel', participantIds: [member], activitySeq: 2, readSeq: 2 })
    await message('chat', 'post')
    await read('chat', 2, 0, member)
    expect(await mark('chat', 'post', member)).toMatchObject({
      readSeq: 1,
      unreadFromMessageId: 'post',
    })
    const mine = await read('chat', 0, 0)

    expect(mine).toEqual({ activitySeq: 2, readSeq: 2, unread: false })
  })

  test('no access, another conversation’s message, nothing counted, a Bot’s own work: refused', async () => {
    expect(await mark('task', 'reply', member)).toBeNull()
    expect(await markConversationUnread(id('task'), owner, randomUUID())).toBeNull()
    await seed('other', { activitySeq: 1, readSeq: 1 })
    await expect(mark('other', 'reply')).rejects.toEqual(refused('message_not_found'))
    await seed('quiet')
    await expect(mark('quiet')).rejects.toEqual(refused('mark_unread_unsupported'))
    await seed('bot', { avatar: '07-ada', activitySeq: 1 })
    await seed('work', { parentSessionId: id('bot'), activitySeq: 1, readSeq: 1 })
    await expect(mark('work')).rejects.toEqual(refused('mark_unread_unsupported'))
  })

  test('the apps are told where the action exists', async () => {
    await seed('bot', { avatar: '07-ada', activitySeq: 1 })
    await seed('work', { parentSessionId: id('bot'), activitySeq: 1 })
    await seed('deep', { parentSessionId: id('work'), activitySeq: 1 })
    await seed('nested-bot', { avatar: '05-rembrandt', parentSessionId: id('bot'), activitySeq: 1 })
    await seed('sub-task', { parentSessionId: id('task'), activitySeq: 1 })
    await seed('orphan', { parentSessionId: id('gone'), activitySeq: 1 })
    await seed('quiet')
    await seed('theirs', { userId: member, activitySeq: 1 })
    await seed('chat', { userId: member, kind: 'channel', activitySeq: 1 })
    const rows = await agentConversations().find({ teamId }).toArray()
    const names = (ids: ReadonlySet<unknown>) =>
      [...ids]
        .map((sessionId) => String(sessionId).slice(teamId.length + 1))
        .sort((a, b) => a.localeCompare(b))
    const all = ['bot', 'chat', 'nested-bot', 'orphan', 'sub-task', 'task']

    expect(names(await markableUnread(rows as never, owner))).toEqual(all)
    // A page of the list that leaves the parents out answers the same.
    const kids = rows.filter((row) => row.parentSessionId)

    expect(names(await markableUnread(kids as never, owner))).toEqual([
      'nested-bot',
      'orphan',
      'sub-task',
    ])
  })
})
