// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb, db } from '@/lib/db'

import { hostInboxNoticeStore } from './host-inbox'
import { inboxContacts, inboxes, inboxMessages } from './inbox-docs'

import type { MessageNotice } from './host-inbox'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const bots: string[] = []
const newBot = () => {
  const bot = `test_host_${run}_${bots.length}`

  bots.push(bot)

  return bot
}
const chatKey = 'a'.repeat(64)
const now = new Date('2026-12-05T12:00:00Z')
const notice = (id: string): MessageNotice => ({
  account: 'acct',
  generation: 1,
  id,
  chatKey,
  fromMe: false,
  group: false,
  kind: 'text',
  timestamp: Math.floor(now.getTime() / 1000) - 5,
})

describe.skipIf(!mongoEnabled)('WhatsApp host notice inbox with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await inboxes().deleteMany({ botId: { $in: bots } })
    await inboxMessages().deleteMany({ botId: { $in: bots } })
    await inboxContacts().deleteMany({ botId: { $in: bots } })
    await db()
      .collection('mexerica_whatsapp_inbox_floors')
      .deleteMany({ _id: { $in: bots } } as never)
    await closeDb()
  })

  test('forgetting a conversation of another bot deletes nothing of theirs', async () => {
    const botA = newBot()
    const botB = newBot()
    const store = hostInboxNoticeStore()

    expect(await store.receiveNotice(botB, notice('B1'), now, { generation: 1 })).toBe(true)
    expect(await store.receiveNotice(botB, notice('B2'), now, { generation: 1 })).toBe(true)
    const [contactB] = (await store.contacts(botB)).contacts

    expect(contactB).toBeDefined()
    // Regression (Safe ALTO 1): no other bot, however the ids line up.
    expect(await store.forget(botA, contactB!.id)).toBe(false)
    expect(await inboxMessages().countDocuments({ botId: botB })).toBe(2)
    expect(await inboxContacts().countDocuments({ botId: botB })).toBe(1)
    // The owner of that conversation still can.
    expect(await store.forget(botB, contactB!.id)).toBe(true)
    expect(await inboxMessages().countDocuments({ botId: botB })).toBe(0)
    expect(await inboxContacts().countDocuments({ botId: botB })).toBe(0)
  })

  test('reading messages asks the bot computer for their content, by chat key', async () => {
    const bot = newBot()
    const asked: { chatKey: string; waIds: string[] }[] = []
    const store = hostInboxNoticeStore(async (_botId, key, waIds) => {
      asked.push({ chatKey: key, waIds })

      return new Map(
        waIds.map((id) => [id, { text: `texto ${id}`, senderName: 'Ana', maskedNumber: '***123' }]),
      )
    })

    expect(await store.receiveNotice(bot, notice('C1'), now, { generation: 1 })).toBe(true)
    const [contact] = (await store.contacts(bot)).contacts
    const page = await store.messages(bot, contact!.id)

    expect(asked).toEqual([{ chatKey, waIds: ['C1'] }])
    expect(page?.messages[0]).toMatchObject({
      text: 'texto C1',
      senderName: 'Ana',
      maskedNumber: '***123',
    })
    const hidden = await store.messages(bot, contact!.id, undefined, {
      groups: false,
      history: false,
    })

    expect(hidden?.messages[0]).not.toHaveProperty('maskedNumber')
    const first = await store.replyTargetHost(bot, contact!.id)

    expect(first?.latest).toBe(page?.messages[0]?.id)
    await store.receiveNotice(bot, notice('C2'), now, { generation: 1 })
    expect((await store.replyTargetHost(bot, contact!.id))?.latest).not.toBe(first?.latest)
    expect(asked).toHaveLength(2)
  })

  test('the bot sees history and groups only as the owner allows; the owner sees all', async () => {
    const bot = newBot()
    const read: string[] = []
    const store = hostInboxNoticeStore(async (_botId, _key, waIds) => {
      read.push(...waIds)

      return new Map(waIds.map((id) => [id, { text: `texto ${id}` }]))
    })
    const keep = (id: string, key: string, over: Partial<MessageNotice> = {}, history?: true) =>
      store.receiveNotice(bot, { ...notice(id), chatKey: key.repeat(64), ...over }, now, {
        generation: 1,
        ...(history ? { history } : {}),
      })

    await keep('OLD', 'a', {}, true)
    await keep('NEW', 'a')
    await keep('GROUP', 'b', { group: true })
    await keep('PAST', 'c', {}, true)
    const all = (await store.contacts(bot)).contacts
    const chatKeys = await Promise.all(all.map((c) => store.chatKeyOf(bot, c.id)))
    const idOf = (key: string) => all[chatKeys.indexOf(key.repeat(64))]!.id
    const [direct, group, past] = [idOf('a'), idOf('b'), idOf('c')]
    const closed = { history: false, groups: false }
    const open = { history: true, groups: true }

    expect(all).toHaveLength(3)
    expect((await store.contacts(bot, undefined, open)).contacts).toHaveLength(3)
    expect((await store.contacts(bot, undefined, closed)).contacts.map((c) => c.id)).toEqual([
      direct,
    ])
    for (const id of [group, past]) {
      expect(await store.contact(bot, id, closed)).toBeNull()
      expect(await store.messages(bot, id, undefined, closed)).toBeNull()
      expect(await store.replyTargetHost(bot, id, undefined, closed)).toBeNull()
      expect((await store.messages(bot, id, undefined, open))!.messages).toHaveLength(1)
    }
    read.length = 0
    const seen = (await store.messages(bot, direct, undefined, closed))!.messages

    // What the bot may not read is not even asked of its computer.
    expect(seen.map((m) => m.text)).toEqual(['texto NEW'])
    expect(read).toEqual(['NEW'])
    const old = (await store.messages(bot, direct))!.messages.find((m) => m.text === 'texto OLD')!

    expect(await store.replyTargetHost(bot, direct, old.id, closed)).not.toHaveProperty('quote')
    expect(await store.replyTargetHost(bot, direct, old.id, open)).toHaveProperty('quote')
  })
  test('a chat forgotten here stays noted until the bot computer deletes it too', async () => {
    const bot = newBot()
    const store = hostInboxNoticeStore()
    const live = { generation: 1 }

    await store.receiveNotice(bot, notice('F1'), now, live)
    const [contact] = (await store.contacts(bot)).contacts

    expect(await store.forgotten(bot)).toEqual([])
    expect(await store.forget(bot, contact!.id)).toBe(true)
    expect(await store.forgotten(bot)).toMatchObject([{ chatKey, keep: [], keepChat: false }])
    // The person writes again before the computer is back: only that stays.
    await store.receiveNotice(bot, notice('F2'), now, live)
    const [first] = await store.forgotten(bot)

    expect(first).toMatchObject({ chatKey, keep: ['F2'], keepChat: true })
    const [again] = (await store.contacts(bot)).contacts

    await store.forget(bot, again!.id)
    // The answer to the first request does not settle the second.
    await store.forgottenThere(bot, first!.id)
    expect(await store.forgotten(bot)).toMatchObject([{ chatKey, keep: [], keepChat: false }])
  })

  test('the retention drops old messages, and only the owner has a chat forgotten', async () => {
    const bot = newBot()
    const store = hostInboxNoticeStore()
    const later = new Date(Date.now() + 40 * 86_400_000)
    const marked = 'b'.repeat(64)

    await store.receiveNotice(bot, notice('R1'), now, { generation: 1 })
    await store.receiveNotice(bot, { ...notice('R2'), chatKey: marked }, now, { generation: 1 })
    for (const contact of (await store.contacts(bot)).contacts)
      if ((await store.chatKeyOf(bot, contact.id)) === marked)
        await store.update(bot, contact.id, { marked: true })
    await store.expire(bot, 90, now)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(2)
    await store.expire(bot, 30, later)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    // A marked contact stays, and so does its address on the bot computer.
    expect((await store.contacts(bot)).contacts).toMatchObject([{ marked: true }])
    expect(await store.chatKeys(bot)).toEqual([marked])
    // The bot computer goes by the age of each message: nothing is asked for a whole chat.
    expect(await store.forgotten(bot)).toEqual([])
  })

  test('the first notices make one inbox, repeat no message, and go after 90 days', async () => {
    const bot = newBot()
    const store = hostInboxNoticeStore()

    await Promise.all(
      [1, 2, 3, 4].map(() => store.receiveNotice(bot, notice('ONCE'), now, { generation: 1 })),
    )
    expect(await inboxes().countDocuments({ botId: bot })).toBe(1)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(1)
    expect(await inboxMessages().indexes()).toContainEqual(
      expect.objectContaining({ key: { receivedAt: 1 }, expireAfterSeconds: 90 * 86_400 }),
    )
  })
})
