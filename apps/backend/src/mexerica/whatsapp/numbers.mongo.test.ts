import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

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

    await numbers.ensure({ botId: id, teamId: 'team', ownerId: 'owner' })
    const before = await numbers.get(id)
    const rev = before?.policyRev ?? 0

    // No list until the first marking creates it.
    expect(before?.replyTo).toBeUndefined()
    await list.remove(id, 'c1')
    expect((await numbers.get(id))?.replyTo).toBeUndefined()
    await Promise.all([list.add(id, 'c1'), list.add(id, 'c2')])
    await list.remove(id, 'c1')
    const after = await numbers.get(id)

    expect([...(after?.replyTo ?? [])]).toEqual(['c2'])
    expect(after?.policyRev).toBe(rev + 4)
    await list.clear(id)
    expect(await numbers.get(id)).toMatchObject({ replyTo: [], policyRev: rev + 5 })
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
