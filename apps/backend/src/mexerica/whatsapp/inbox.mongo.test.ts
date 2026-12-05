import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { inboxContacts, inboxMessages, mongoInbox } from './inbox'
import { sessionSealKeys } from './session-crypto'

import type { InboxIncoming } from './inbox'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const bot = `test_${randomBytes(6).toString('hex')}`
const other = `${bot}_other`
const keyA = randomBytes(32).toString('hex')
const keyB = randomBytes(32).toString('hex')
const now = new Date('2026-12-05T12:00:00Z')
const at = (days: number) => new Date(now.getTime() + days * 86_400_000)

const message = (over: Partial<InboxIncoming> = {}): InboxIncoming => ({
  id: `M${randomBytes(6).toString('hex').toUpperCase()}`,
  chat: '5511987654321@s.whatsapp.net',
  sender: '5511987654321@s.whatsapp.net',
  fromMe: false,
  group: false,
  pushName: 'Maria',
  kind: 'text',
  text: 'segredo da Maria',
  timestamp: Math.floor(now.getTime() / 1000) - 5,
  ...over,
})

describe.skipIf(!mongoEnabled)('WhatsApp inbox with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await inboxMessages().deleteMany({ botId: { $in: [bot, other] } })
    await inboxContacts().deleteMany({ botId: { $in: [bot, other] } })
    await closeDb()
  })

  test('a message is stored once, counted once and sealed at rest', async () => {
    const inbox = mongoInbox(() => sessionSealKeys(keyA))
    const first = message()

    expect(await inbox.receive(bot, first, now)).toBe(true)
    expect(await inbox.receive(bot, first, now)).toBe(false)
    await inbox.receive(bot, message({ fromMe: true, pushName: undefined, text: 'resposta' }), now)
    const [contact] = await inbox.contacts(bot)

    expect(contact).toMatchObject({
      name: 'Maria',
      maskedNumber: '+55 •• ••••-••21',
      group: false,
      marked: false,
      unread: 1,
    })
    const raw = JSON.stringify([
      await inboxContacts().find({ botId: bot }).toArray(),
      await inboxMessages().find({ botId: bot }).toArray(),
    ])

    expect(raw).not.toContain('987654321')
    expect(raw).not.toContain('segredo')
    expect(raw).not.toContain('Maria')
    const messages = await inbox.messages(bot, contact!.id)

    expect(messages).toHaveLength(2)
    expect(messages?.map((m) => [m.fromMe, m.text])).toEqual(
      expect.arrayContaining([
        [false, 'segredo da Maria'],
        [true, 'resposta'],
      ]),
    )
    expect(await inbox.messages(other, contact!.id)).toBeNull()
  })

  test('marking, reading, deleting one conversation and another bot never sees it', async () => {
    const inbox = mongoInbox(() => sessionSealKeys(keyA))
    const [contact] = await inbox.contacts(bot)

    expect(await inbox.update(other, contact!.id, { marked: true })).toBeNull()
    expect(await inbox.update(bot, contact!.id, { marked: true, read: true })).toMatchObject({
      marked: true,
      unread: 0,
    })
    expect(await inbox.update(bot, 'not-an-id', { read: true })).toBeNull()
    await inbox.receive(other, message({ chat: '5511900001111@s.whatsapp.net' }), now)
    expect(await inbox.contacts(other)).toHaveLength(1)
    const [theirs] = await inbox.contacts(other)

    expect(await inbox.forget(bot, theirs!.id)).toBe(false)
    expect(await inbox.forget(other, theirs!.id)).toBe(true)
    expect(await inbox.contacts(other)).toEqual([])
    expect(await inboxMessages().countDocuments({ botId: other })).toBe(0)
  })

  test('a group keeps who said what, and other content stays without text', async () => {
    const inbox = mongoInbox(() => sessionSealKeys(keyA))
    const chat = '120363000000000000@g.us'

    await inbox.receive(
      bot,
      message({ chat, group: true, sender: '5511911112222@s.whatsapp.net', pushName: 'Ana' }),
      now,
    )
    await inbox.receive(bot, message({ kind: 'other', text: undefined }), now)
    const group = (await inbox.contacts(bot)).find((c) => c.group)

    expect(group).toMatchObject({ name: null, maskedNumber: null, unread: 1 })
    expect((await inbox.messages(bot, group!.id))?.[0]).toMatchObject({ senderName: 'Ana' })
    const direct = (await inbox.contacts(bot)).find((c) => !c.group)
    const kinds = (await inbox.messages(bot, direct!.id))?.map((m) => [m.kind, m.text])

    expect(kinds).toContainEqual(['other', null])
  })

  test('after a key rotation the same chat keeps its contact and old text still opens', async () => {
    const before = await mongoInbox(() => sessionSealKeys(keyA)).contacts(bot)
    const rotated = mongoInbox(() => sessionSealKeys(keyB, keyA))

    await rotated.receive(bot, message({ text: 'depois da troca' }), now)
    const after = await rotated.contacts(bot)

    expect(new Set(after.map((c) => c.id))).toEqual(new Set(before.map((c) => c.id)))
    const direct = after.find((c) => !c.group)
    const texts = (await rotated.messages(bot, direct!.id))?.map((m) => m.text)

    expect(texts).toContain('segredo da Maria')
    expect(texts).toContain('depois da troca')
    expect(await mongoInbox(() => sessionSealKeys(keyB)).contacts(bot)).toHaveLength(after.length)
  })

  test('retention deletes old messages and unmarked contacts left empty; wipe deletes all', async () => {
    const inbox = mongoInbox(() => sessionSealKeys(keyB, keyA))

    await inbox.receive(other, message({ chat: '5511933334444@s.whatsapp.net' }), now)
    await inbox.expire(bot, 7, at(8))
    await inbox.expire(other, 7, at(8))
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    expect((await inbox.contacts(bot)).map((c) => c.marked)).toEqual([true])
    expect(await inbox.contacts(other)).toEqual([])
    await inbox.receive(bot, message(), at(9))
    await inbox.expire(bot, 30, at(10))
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(1)
    await inbox.wipe(bot)
    expect(await inbox.contacts(bot)).toEqual([])
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
  })
})
