import { randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { inboxContacts } from './inbox-docs'
import { mongoNumberStore, whatsappNumberCollection } from './numbers'
import { mongoReplyList } from './reply-list'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const bot = `test_${randomBytes(6).toString('hex')}`

describe.skipIf(!mongoEnabled)('WhatsApp numbers with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await whatsappNumberCollection().deleteMany({
      _id: { $in: [bot, `${bot}_b`, `${bot}_c`, `${bot}_p`] },
    })
    await closeDb()
  })

  test('who the bot may answer lives on the number, each change one write with a new revision', async () => {
    const numbers = mongoNumberStore()
    const list = mongoReplyList()
    const id = `${bot}_p`
    const contact = (marked: boolean) => ({
      _id: new ObjectId(),
      inboxId: new ObjectId(),
      botId: id,
      key: randomBytes(4).toString('hex'),
      sealed: {} as never,
      group: false,
      marked,
      readAt: null,
      lastAt: new Date(),
      touchedAt: new Date(),
      createdAt: new Date(),
    })
    const [marked, other] = [contact(true), contact(false)]

    await inboxContacts().insertMany([marked, other])
    await numbers.ensure({ botId: id, teamId: 'team', ownerId: 'owner' })
    await whatsappNumberCollection().updateOne({ _id: id }, { $unset: { replyTo: 1 } })
    // An older server's number: nobody until its marked contacts are copied, once.
    expect((await numbers.get(id))?.replyTo).toBeUndefined()
    await list.ensure(id)
    const copied = await numbers.get(id)

    expect(copied?.replyTo).toEqual([marked._id.toHexString()])
    await inboxContacts().updateOne({ _id: other._id }, { $set: { marked: true } })
    await list.ensure(id)
    expect((await numbers.get(id))?.replyTo).toEqual([marked._id.toHexString()])
    const rev = copied?.policyRev ?? 0

    await list.add(id, other._id.toHexString())
    await list.remove(id, marked._id.toHexString())
    expect(await numbers.get(id)).toMatchObject({
      replyTo: [other._id.toHexString()],
      policyRev: rev + 2,
    })
    await list.clear(id)
    expect(await numbers.get(id)).toMatchObject({ replyTo: [], policyRev: rev + 3 })
    // A change that lands between the copy's reads raises the revision, and the copy is redone.
    await whatsappNumberCollection().updateOne({ _id: id }, { $unset: { replyTo: 1 } })
    await inboxContacts().updateOne({ _id: other._id }, { $set: { marked: false } })
    const removing = list.remove(id, marked._id.toHexString())

    await Promise.all([removing, list.ensure(id)])
    expect((await numbers.get(id))?.replyTo).toEqual([])
  })

  test('choices sent at the same time each keep their own path', async () => {
    const numbers = mongoNumberStore()
    const id = `${bot}_c`

    await numbers.ensure({ botId: id, teamId: 'team', ownerId: 'owner' })
    await numbers.setChoices(id, { settings: { sendMode: 'auto', power: 'reply-direct' } })
    await Promise.all([
      numbers.setChoices(id, { settings: { sendMode: 'ask' } }),
      numbers.setChoices(id, { replyLimits: { perMinute: 5 } }),
      numbers.setChoices(id, { replyLimits: { delaySeconds: 0 }, retentionDays: 7 }),
    ])
    expect(await numbers.get(id)).toMatchObject({
      settings: { sendMode: 'ask', power: 'reply-direct' },
      replyLimits: { perMinute: 5, delaySeconds: 0 },
      retentionDays: 7,
      policyRev: 4,
    })
    await numbers.setChoices(id, {})
    expect((await numbers.get(id))?.policyRev).toBe(5)
  })

  test('created once, updated in place, listed while live, removed by generation and restored after it', async () => {
    const numbers = mongoNumberStore()
    const first = await numbers.ensure({ botId: bot, teamId: 'team', ownerId: 'owner' })

    expect(first).toMatchObject({
      botId: bot,
      state: 'off',
      settings: {},
      risk: null,
      generation: 0,
    })
    await numbers.update(bot, { settings: { wake: 'interval' } })
    expect((await numbers.ensure({ botId: bot, teamId: 'x', ownerId: 'y' })).settings).toEqual({
      wake: 'interval',
    })
    await numbers.update(bot, { state: 'connected', maskedNumber: '+55 •• ••••-••50' })
    await numbers.ensure({ botId: `${bot}_b`, teamId: 'team', ownerId: 'owner' })
    const live = (await numbers.live()).map((number) => number.botId)

    expect(live).toContain(bot)
    expect(live).not.toContain(`${bot}_b`)
    expect(
      await numbers.updateIf(bot, { states: ['off'], generation: 0 }, { state: 'pairing' }),
    ).toBeNull()
    expect(
      (await numbers.updateIf(bot, { states: ['connected'], generation: 0 }, { state: 'off' }))
        ?.state,
    ).toBe('off')
    await numbers.remove(bot, 0)
    expect(await numbers.get(bot)).toBeNull()
    expect((await numbers.live()).map((number) => number.botId)).not.toContain(bot)
    expect(await numbers.ensure({ botId: bot, teamId: 'team', ownerId: 'owner' })).toMatchObject({
      state: 'off',
      settings: {},
      risk: null,
      generation: 1,
    })
    await numbers.updateIf(
      bot,
      { states: ['off'], generation: 1 },
      { state: 'pairing', generation: 2 },
    )
    await numbers.remove(bot, 0)
    expect(await numbers.get(bot)).toMatchObject({ state: 'pairing', generation: 2 })
    await numbers.update(bot, { pendingStop: 1 })
    await numbers.clearPendingStop(bot, 0)
    expect((await numbers.get(bot))?.pendingStop).toBe(1)
    await numbers.clearPendingStop(bot, 1)
    expect((await numbers.get(bot))?.pendingStop).toBeNull()
    const all: string[] = []

    for await (const number of numbers.all()) all.push(number.botId)
    expect(all).toContain(bot)
  })
})
