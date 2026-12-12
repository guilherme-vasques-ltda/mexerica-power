import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { inboxContacts, inboxes, inboxMessages, mongoInbox } from './inbox'
import { PAGE_LIMIT, parseCursor } from './inbox-docs'
import { markWiped } from './inbox-history'
import { replyTarget } from './inbox-reply'
import { sessionSealKeys } from './session-crypto'

import type { InboxIncoming } from './inbox'
import type { BotView } from './inbox-history'
import type { SentReply } from './inbox-sent'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const bots: string[] = []
const newBot = () => {
  const bot = `test_${run}_${bots.length}`

  bots.push(bot)

  return bot
}
const keyA = randomBytes(32).toString('hex')
const keyB = randomBytes(32).toString('hex')
const onlyA = () => sessionSealKeys(keyA)
// The store stamps contacts with the wall clock, so the test's clock starts there too.
const now = new Date()
const at = (days: number) => new Date(now.getTime() + days * 86_400_000)
const maria = '5511987654321@s.whatsapp.net'

const message = (over: Partial<InboxIncoming> = {}): InboxIncoming => ({
  id: `M${randomBytes(8).toString('hex').toUpperCase()}`,
  chat: maria,
  sender: maria,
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
    await inboxes().deleteMany({ botId: { $in: bots } })
    await db()
      .collection('mexerica_whatsapp_inbox_floors')
      .deleteMany({ _id: { $in: bots } } as never)
    await inboxMessages().deleteMany({ botId: { $in: bots } })
    await inboxContacts().deleteMany({ botId: { $in: bots } })
    await closeDb()
  })

  test('a message is stored once, sealed at rest, and unread until read', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const first = message()

    expect(await inbox.receive(bot, first, now)).toBe(true)
    expect(await inbox.receive(bot, first, now)).toBe(false)
    await inbox.receive(bot, message({ fromMe: true, pushName: undefined, text: 'resposta' }), now)
    const [contact] = (await inbox.contacts(bot)).contacts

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
    const page = await inbox.messages(bot, contact!.id)

    expect(page?.messages.map((m) => [m.fromMe, m.text])).toEqual(
      expect.arrayContaining([
        [false, 'segredo da Maria'],
        [true, 'resposta'],
      ]),
    )
    expect(await inbox.update(bot, contact!.id, { read: true }, at(0.001))).toMatchObject({
      unread: 0,
    })
    await inbox.receive(bot, message(), at(0.002))
    expect((await inbox.contact(bot, contact!.id))?.unread).toBe(1)
  })

  test('history is kept as already read and ages from when it was sent; new messages stay unread', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const sent = Math.floor(at(-10).getTime() / 1000)

    expect(await inbox.receive(bot, message({ timestamp: sent }), now, { history: true })).toBe(
      true,
    )
    expect(
      await inbox.receive(bot, message({ timestamp: sent + 60 }), now, { history: true }),
    ).toBe(true)
    let [contact] = (await inbox.contacts(bot)).contacts

    expect(contact).toMatchObject({ unread: 0, lastAt: new Date((sent + 60) * 1000).toISOString() })
    expect(
      (await inboxMessages().find({ botId: bot }).toArray()).map((doc) => doc.receivedAt.getTime()),
    ).toEqual(expect.arrayContaining([sent * 1000, (sent + 60) * 1000]))
    await inbox.receive(bot, message(), now)
    ;[contact] = (await inbox.contacts(bot)).contacts
    expect(contact?.unread).toBe(1)
    await inbox.expire(bot, 7, now)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(1)
  })

  test('after the owner clears the inbox, history from before never comes back', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const clock = Date.now()
    const before = message({ timestamp: Math.floor(clock / 1000) - 3600 })
    const later = new Date(clock + 120_000)

    await inbox.receive(bot, before, new Date(clock), { history: true })
    await inbox.wipe(bot)
    expect(await inbox.receive(bot, before, later, { history: true })).toBe(false)
    expect(await inbox.receive(bot, before, later)).toBe(true)
    const after = message({ timestamp: Math.floor(clock / 1000) + 60 })

    expect(await inbox.receive(bot, after, later, { history: true })).toBe(true)
  })

  test('a clear that lands between the check and the write takes the write back', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const clock = Date.now()
    const old = message({ timestamp: Math.floor(clock / 1000) - 3600 })
    const seen: unknown[] = []
    // The clear's mark lands after the first check, on a new inbox the write opened; until the
    // write is taken back, no read shows it.
    const stillLive = async () => {
      await markWiped(bot, new Date(clock))
      const owner = (await inbox.contacts(bot)).contacts
      const contact = await inboxContacts().findOne({ botId: bot })

      seen.push(owner.length, await inbox.messages(bot, contact!._id.toHexString()))

      return true
    }

    expect(await inbox.receive(bot, old, new Date(clock), { history: true, stillLive })).toBe(false)
    expect(seen).toEqual([0, null])
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    expect(await inboxContacts().countDocuments({ botId: bot })).toBe(0)
  })

  test('a history row written in the race of a clear is never read, in a chat that shows', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const clock = Date.now()
    const live = message({ text: 'depois da limpeza', timestamp: Math.floor(clock / 1000) })
    const old = message({ text: 'antes da limpeza', timestamp: Math.floor(clock / 1000) - 3600 })
    let shown: unknown

    await inbox.receive(bot, live, new Date(clock + 1000))
    const stillLive = async () => {
      await markWiped(bot, new Date(clock - 60_000))
      const id = (await inbox.contacts(bot)).contacts[0]!.id

      shown = (await inbox.messages(bot, id))?.messages.map((m) => m.text)

      return true
    }

    await inbox.receive(bot, old, new Date(clock + 2000), { history: true, stillLive })
    expect(shown).toEqual(['depois da limpeza'])
  })

  test('history never names, orders or adds unread to a chat the bot may see', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const sent = Math.floor(now.getTime() / 1000)
    const strict = { history: false, groups: false }

    await inbox.receive(bot, message({ timestamp: sent - 60 }), now)
    const before = (await inbox.contacts(bot, undefined, strict)).contacts[0]!

    await inbox.receive(bot, message({ pushName: 'Apelido antigo', timestamp: sent - 5 }), now, {
      history: true,
    })
    for (const view of [undefined, strict]) {
      const after = (await inbox.contacts(bot, undefined, view)).contacts[0]!

      expect([after.name, after.lastAt, after.unread]).toEqual(['Maria', before.lastAt, 1])
    }
    const onlyOld = '5511900000002@s.whatsapp.net'

    await inbox.receive(
      bot,
      message({
        chat: onlyOld,
        sender: onlyOld,
        pushName: 'Só no histórico',
        timestamp: sent - 30,
      }),
      now,
      { history: true },
    )
    const owner = (await inbox.contacts(bot)).contacts.find((c) => c.name === 'Só no histórico')

    expect(owner?.unread).toBe(0)
    expect((await inbox.contacts(bot, undefined, strict)).contacts).toHaveLength(1)
  })

  test('a reply quotes a history message only when the bot may read history', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message({ text: 'nova' }), now)
    await inbox.receive(bot, message({ text: 'antiga', timestamp: 1_700_000_000 }), now, {
      history: true,
    })
    const contact = (await inbox.contacts(bot)).contacts[0]!
    const page = await inbox.messages(bot, contact.id)
    const quoteOf = async (text: string, history: boolean) => {
      const id = page!.messages.find((m) => m.text === text)!.id
      const target = await replyTarget(onlyA(), bot, contact.id, id, { history, groups: false })

      return Boolean(target?.quote)
    }

    expect(await quoteOf('nova', false)).toBe(true)
    expect(await quoteOf('antiga', false)).toBe(false)
    expect(await quoteOf('antiga', true)).toBe(true)
  })

  test('history racing a clear never survives it', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const clock = Date.now()
    const sent = Math.floor(clock / 1000) - 3600
    const writes = Array.from({ length: 40 }, (_, i) =>
      inbox.receive(bot, message({ timestamp: sent + i }), new Date(clock), { history: true }),
    )

    await Promise.all([...writes, inbox.wipe(bot)])
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
  })

  test('a clear holds when the number is removed and linked again', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const clock = Date.now()
    const old = message({ timestamp: Math.floor(clock / 1000) - 3600 })
    const later = new Date(clock + 120_000)

    await inbox.receive(bot, old, new Date(clock), { history: true, generation: 1 })
    await inbox.wipe(bot)
    await inbox.wipe(bot, 1)
    expect(await inbox.receive(bot, old, later, { history: true, generation: 2 })).toBe(false)
    const fresh = message({ timestamp: Math.floor(clock / 1000) + 60 })

    expect(await inbox.receive(bot, fresh, later, { generation: 2 })).toBe(true)
  })

  test('the bot sees history and groups only as the owner allows; the owner sees all', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const group = '1203630@g.us'
    const old = Math.floor(now.getTime() / 1000) - 3600
    const onlyOld = '5511900000001@s.whatsapp.net'

    await inbox.receive(bot, message({ chat: onlyOld, sender: onlyOld, timestamp: old }), now, {
      history: true,
    })
    await inbox.receive(bot, message({ text: 'antiga', timestamp: old }), now, { history: true })
    await inbox.receive(bot, message({ text: 'nova' }), now)
    await inbox.receive(bot, message({ chat: group, group: true, text: 'grupo' }), now)
    const names = async (view?: BotView) =>
      (await inbox.contacts(bot, undefined, view)).contacts.length
    const strict = { history: false, groups: false }
    const maria = (await inbox.contacts(bot, undefined, strict)).contacts[0]!
    const texts = async (view?: BotView) =>
      (await inbox.messages(bot, maria.id, undefined, view))?.messages.map((m) => m.text)

    expect(await names()).toBe(3)
    expect(await names(strict)).toBe(1)
    expect(await names({ history: true, groups: false })).toBe(2)
    expect(await names({ history: false, groups: true })).toBe(2)
    expect(await texts()).toEqual(['nova', 'antiga'])
    expect(await texts(strict)).toEqual(['nova'])
    expect(await texts({ history: true, groups: false })).toEqual(['nova', 'antiga'])
    expect(maria.last?.text).toBe('nova')
    const groupId = (await inbox.contacts(bot)).contacts.find((c) => c.group)!.id

    expect(await inbox.contact(bot, groupId, strict)).toBeNull()
    expect(await inbox.messages(bot, groupId, undefined, strict)).toBeNull()
    expect(await inbox.contact(bot, groupId)).not.toBeNull()
  })

  test('marking, deleting one conversation, and another bot never sees it', async () => {
    const bot = newBot()
    const other = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    await inbox.receive(other, message({ chat: '5511900001111@s.whatsapp.net' }), now)
    const [contact] = (await inbox.contacts(bot)).contacts
    const [theirs] = (await inbox.contacts(other)).contacts

    expect(await inbox.update(other, contact!.id, { marked: true })).toBeNull()
    expect(await inbox.messages(other, contact!.id)).toBeNull()
    expect((await inbox.update(bot, contact!.id, { marked: true }))?.marked).toBe(true)
    expect(await inbox.update(bot, 'not-an-id', { read: true })).toBeNull()
    expect(await inbox.forget(bot, theirs!.id)).toBe(false)
    expect(await inbox.forget(other, theirs!.id)).toBe(true)
    expect((await inbox.contacts(other)).contacts).toEqual([])
    expect(await inboxMessages().countDocuments({ botId: other })).toBe(0)
  })

  test('a group keeps who said what, and other content stays without text', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const chat = '120363000000000000@g.us'

    await inbox.receive(
      bot,
      message({ chat, group: true, sender: '5511911112222@s.whatsapp.net', pushName: 'Ana' }),
      now,
    )
    await inbox.receive(bot, message({ kind: 'other', text: undefined }), now)
    const { contacts } = await inbox.contacts(bot)
    const group = contacts.find((c) => c.group)

    expect(group).toMatchObject({ name: null, maskedNumber: null, unread: 1 })
    expect((await inbox.messages(bot, group!.id))?.messages[0]).toMatchObject({
      senderName: 'Ana',
    })
    const direct = contacts.find((c) => !c.group)

    expect((await inbox.messages(bot, direct!.id))?.messages[0]).toMatchObject({
      kind: 'other',
      text: null,
    })
  })

  test('a sealed value moved to another contact of the same bot does not open', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    await inbox.receive(bot, message({ chat: '5511900002222@s.whatsapp.net', pushName: 'Ze' }), now)
    const [one, two] = await inboxContacts().find({ botId: bot }).toArray()
    const m1 = await inboxMessages().findOne({ botId: bot, contactId: one!._id })
    const m2 = await inboxMessages().findOne({ botId: bot, contactId: two!._id })

    await inboxContacts().updateOne({ _id: one!._id }, { $set: { sealed: two!.sealed } })
    await inboxMessages().updateOne({ _id: m1!._id }, { $set: { sealed: m2!.sealed } })
    const moved = await inbox.contact(bot, one!._id.toHexString())

    expect(moved?.name).toBeNull()
    const texts = (await inbox.messages(bot, one!._id.toHexString()))?.messages.map((m) => m.text)

    expect(texts).toEqual([null])
  })

  test('after a rotation the sweep re-seals everything: the new key alone reads it all, same contact', async () => {
    const bot = newBot()

    await mongoInbox(onlyA).receive(bot, message(), now)
    const [before] = (await mongoInbox(onlyA).contacts(bot)).contacts

    await mongoInbox(onlyA).update(bot, before!.id, { marked: true })
    const rotated = mongoInbox(() => sessionSealKeys(keyB, keyA))

    await rotated.receive(bot, message({ text: 'depois da troca' }), now)
    expect((await rotated.contacts(bot)).contacts.map((c) => c.id)).toEqual([before!.id])
    await rotated.expire(bot, 30, now)
    const onlyB = mongoInbox(() => sessionSealKeys(keyB))
    const [after] = (await onlyB.contacts(bot)).contacts

    expect(after).toMatchObject({ id: before!.id, name: 'Maria', marked: true })
    const texts = (await onlyB.messages(bot, after!.id))?.messages.map((m) => m.text)

    expect(texts).toEqual(expect.arrayContaining(['segredo da Maria', 'depois da troca']))
    await onlyB.receive(bot, message({ text: 'só com a nova' }), now)
    expect((await onlyB.contacts(bot)).contacts).toHaveLength(1)
  })

  test('the same message id in two chats is two messages; a repeat in one chat is one', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)
    const id = 'SAMEID0001'

    expect(await inbox.receive(bot, message({ id }), now)).toBe(true)
    expect(
      await inbox.receive(bot, message({ id, chat: '5511900003333@s.whatsapp.net' }), now),
    ).toBe(true)
    expect(await inbox.receive(bot, message({ id }), now)).toBe(false)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(2)
  })

  test('a deleted inbox stays deleted: a new one starts empty and a crash halfway is finished', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    const old = await inboxes().findOne({ botId: bot, retired: false })

    await inbox.wipe(bot)
    expect((await inbox.contacts(bot)).contacts).toEqual([])
    await inbox.receive(bot, message({ text: 'na caixa nova' }), now)
    const fresh = await inboxes().findOne({ botId: bot, retired: false })

    expect(fresh?._id.equals(old!._id)).toBe(false)
    // A copy that retired the new inbox and stopped before deleting its data.
    await inboxes().updateOne({ _id: fresh!._id }, { $set: { retired: true, retiredAt: now } })
    expect(await inboxMessages().countDocuments({ inboxId: fresh!._id })).toBe(1)
    await inbox.cleanRetired(now)
    expect(await inboxMessages().countDocuments({ inboxId: fresh!._id })).toBe(0)
    expect(await inboxContacts().countDocuments({ inboxId: fresh!._id })).toBe(0)
    expect(await inboxes().countDocuments({ _id: fresh!._id })).toBe(1)
  })

  test('a late removal of an old generation never retires the inbox of the bot linked again', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now, { generation: 2 })
    await inbox.wipe(bot, 3)
    await inbox.receive(bot, message({ text: 'vida nova' }), now, { generation: 4 })
    // The second copy finishing the same old removal.
    await inbox.wipe(bot, 3)
    const { contacts } = await inbox.contacts(bot)

    expect(contacts).toHaveLength(1)
    expect((await inbox.messages(bot, contacts[0]!.id))?.messages.map((m) => m.text)).toEqual([
      'vida nova',
    ])
  })

  test('a delivery of a removed generation never brings its inbox back to the next life', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message({ text: 'antiga' }), now, { generation: 5 })
    // The removal of generation 5 has retired the inbox but not yet removed the number.
    await inbox.wipe(bot, 5)
    expect(await inbox.receive(bot, message({ text: 'no meio' }), now, { generation: 5 })).toBe(
      false,
    )
    // A copy that passed the floor check before the removal and wrote its inbox after it.
    await inboxes().insertOne({
      ...(await inboxes().findOne({ botId: bot }))!,
      _id: new ObjectId(),
      retired: false,
      retiredAt: null,
      cleanedAt: null,
    })
    await inbox.receive(bot, message({ text: 'vida nova' }), now, { generation: 6 })
    const { contacts } = await inbox.contacts(bot)

    expect(contacts).toHaveLength(1)
    expect((await inbox.messages(bot, contacts[0]!.id))?.messages.map((m) => m.text)).toEqual([
      'vida nova',
    ])
    expect(await inboxes().countDocuments({ botId: bot, retired: false })).toBe(1)
    expect((await inboxes().findOne({ botId: bot, retired: false }))?.generation).toBe(6)
    // A delivery of generation 5 that arrives only now, with the new inbox in place.
    const writes = async () =>
      (await inboxMessages().countDocuments({ botId: bot })) +
      (await inboxContacts().countDocuments({ botId: bot }))
    const before = await writes()

    expect(
      await inbox.receive(
        bot,
        message({ text: 'atrasada', chat: '5511900004444@s.whatsapp.net' }),
        now,
        {
          generation: 5,
          stillLive: async () => {
            throw new Error('never reached: nothing was written')
          },
        },
      ),
    ).toBe(false)
    expect(await writes()).toBe(before)
  })

  test('a retired inbox left with data after a day is cleaned before its record goes', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    const doc = await inboxes().findOne({ botId: bot, retired: false })

    await inboxes().updateOne(
      { _id: doc!._id },
      { $set: { retired: true, retiredAt: now, cleanedAt: now } },
    )
    await inbox.cleanRetired(at(3))
    expect(await inboxMessages().countDocuments({ inboxId: doc!._id })).toBe(0)
    expect(await inboxContacts().countDocuments({ inboxId: doc!._id })).toBe(0)
    expect(await inboxes().countDocuments({ _id: doc!._id })).toBe(0)
  })

  test('a delivery that lands while the inbox is deleted takes its write back', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    const late = await inbox.receive(bot, message({ text: 'atrasada' }), now, {
      stillLive: async () => {
        await inbox.wipe(bot)

        return true
      },
    })

    expect(late).toBe(false)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    expect(await inboxContacts().countDocuments({ botId: bot })).toBe(0)
  })

  test('pages never skip messages that share a second', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    for (let index = 0; index < PAGE_LIMIT + 5; index++) {
      await inbox.receive(bot, message({ text: `n${index}` }), now)
    }
    const [contact] = (await inbox.contacts(bot)).contacts
    const first = await inbox.messages(bot, contact!.id)
    const second = await inbox.messages(bot, contact!.id, parseCursor(first!.next ?? undefined))
    const seen = new Set([...first!.messages, ...second!.messages].map((m) => m.text))

    expect(first!.messages).toHaveLength(PAGE_LIMIT)
    expect(second!.messages).toHaveLength(5)
    expect(second!.next).toBeNull()
    expect(seen.size).toBe(PAGE_LIMIT + 5)
  })

  test('retention deletes old messages and unmarked contacts left empty; marked ones stay', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    await inbox.receive(bot, message({ chat: '5511933334444@s.whatsapp.net' }), now)
    const marked = (await inbox.contacts(bot)).contacts.find((c) => c.name === 'Maria')

    await inbox.update(bot, marked!.id, { marked: true })
    await inbox.expire(bot, 7, at(8))
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    expect((await inbox.contacts(bot)).contacts.map((c) => c.id)).toEqual([marked!.id])
    await inbox.receive(bot, message(), at(9))
    await inbox.expire(bot, 30, at(10))
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(1)
    await inbox.wipe(bot)
    expect((await inbox.contacts(bot)).contacts).toEqual([])
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
  })

  test('a delivery that finds the number gone after its write takes the write back', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    expect(await inbox.receive(bot, message(), now, { stillLive: async () => false })).toBe(false)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    expect(await inboxContacts().countDocuments({ botId: bot })).toBe(0)
  })

  const sent = (text: string, over: Partial<SentReply> = {}): SentReply => ({
    text,
    at: new Date(now.getTime() + 1000),
    stillLive: async () => true,
    ...over,
  })

  test('the bot’s reply is kept sealed, said to be the bot’s, and leads the contact list', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    const [first] = (await inbox.contacts(bot)).contacts
    const reply = sent(`resposta do bot ${'x'.repeat(200)}`, { id: 'BOTREPLY1' })

    expect(await inbox.keepSent(bot, first!.id, reply)).toBe(true)
    await inbox.receive(
      bot,
      message({ fromMe: true, pushName: undefined, text: 'do celular' }),
      now,
    )
    expect(
      await inbox.keepSent(bot, first!.id, sent('talvez', { at: new Date(now.getTime() + 2000) })),
    ).toBe(true)
    // The phone's echo of the reply is the same message, still the bot's.
    expect(await inbox.receive(bot, message({ id: 'BOTREPLY1', fromMe: true }), now)).toBe(false)
    const [contact] = (await inbox.contacts(bot)).contacts

    expect(contact?.unread).toBe(1)
    expect(contact?.last).toEqual({
      by: 'bot',
      kind: 'text',
      text: 'talvez',
      at: expect.any(String),
    })
    const page = await inbox.messages(bot, contact!.id)

    expect(page?.messages.map((m) => [m.by, m.delivery, m.text?.slice(0, 15)])).toEqual([
      ['bot', 'unknown', 'talvez'],
      ['bot', undefined, 'resposta do bot'],
      ['phone', undefined, 'do celular'],
      ['contact', undefined, 'segredo da Mari'],
    ])
    const raw = JSON.stringify(await inboxMessages().find({ botId: bot }).toArray())

    expect(raw).not.toContain('resposta do bot')
    expect(raw).not.toContain('talvez')
  })

  test('an echo stored first becomes the bot’s when its reply is kept; the preview is cut short', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(
      bot,
      message({ id: 'ECHO1', fromMe: true, pushName: undefined, text: 'y'.repeat(300) }),
      now,
    )
    const [contact] = (await inbox.contacts(bot)).contacts

    expect(await inbox.keepSent(bot, contact!.id, sent('y', { id: 'ECHO1' }))).toBe(false)
    const [after] = (await inbox.contacts(bot)).contacts

    expect(after?.last?.by).toBe('bot')
    expect(after?.last?.text).toHaveLength(120)
  })

  test('a reply that lands after the owner deleted the chat or the inbox brings nothing back', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    const [contact] = (await inbox.contacts(bot)).contacts

    await inbox.forget(bot, contact!.id)
    expect(await inbox.keepSent(bot, contact!.id, sent('tarde', { id: 'LATE1' }))).toBe(false)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    expect(await inboxContacts().countDocuments({ botId: bot })).toBe(0)

    await inbox.receive(bot, message(), now)
    const [again] = (await inbox.contacts(bot)).contacts

    await inbox.wipe(bot)
    expect(await inbox.keepSent(bot, again!.id, sent('tarde', { id: 'LATE2' }))).toBe(false)
    expect(await inboxes().countDocuments({ botId: bot, retired: false })).toBe(0)
    expect(await inboxMessages().countDocuments({ botId: bot, waId: 'LATE2' })).toBe(0)
  })

  test('a deletion that races the write takes the reply back', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    const [contact] = (await inbox.contacts(bot)).contacts
    const racing = sent('corrida', {
      id: 'RACE1',
      stillLive: async () => {
        await inbox.forget(bot, contact!.id)

        return true
      },
    })

    expect(await inbox.keepSent(bot, contact!.id, racing)).toBe(false)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    await inbox.receive(bot, message(), now)
    const [next] = (await inbox.contacts(bot)).contacts

    expect(
      await inbox.keepSent(bot, next!.id, sent('número trocado', { stillLive: async () => false })),
    ).toBe(false)
    expect(await inboxMessages().countDocuments({ botId: bot, fromMe: true })).toBe(0)
    expect((await inbox.contact(bot, next!.id))?.lastAt).toBe(next?.lastAt)
  })

  test('the bot’s replies go with the retention and the conversation', async () => {
    const bot = newBot()
    const inbox = mongoInbox(onlyA)

    await inbox.receive(bot, message(), now)
    const [contact] = (await inbox.contacts(bot)).contacts

    await inbox.keepSent(bot, contact!.id, sent('R1', { id: 'R1' }))
    await inbox.update(bot, contact!.id, { marked: true })
    // Kept now, by the real clock: a week past it is gone.
    await inbox.expire(bot, 7, new Date(Date.now() + 8 * 86_400_000))
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
    await inbox.keepSent(bot, contact!.id, sent('R2', { id: 'R2', at: at(8) }))
    expect(await inbox.forget(bot, contact!.id)).toBe(true)
    expect(await inboxMessages().countDocuments({ botId: bot })).toBe(0)
  })
})
