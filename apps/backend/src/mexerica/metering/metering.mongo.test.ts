import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { meteringReport } from '@/mexerica/admin/metering'
import { MEXERICA_TEAM_DATA } from '@/mexerica/team-data/registry'

import { recordUsage, usageEvents } from './events'
import { meterVoiceCall, meterVoiceUse } from './sources'

import type { UsageInput } from './events'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = crypto.randomUUID()
const payer = `metering-payer-${run}`
const other = `metering-other-${run}`
const gone = `metering-gone-${run}`
const team = `metering-team-${run}`
// A month of its own, far back, so the report reads only this run's events.
const MONTH = '2001-02'
const at = new Date('2001-02-03T04:05:06Z')
const prices = {
  prices: { 'voice-live': { seconds: 0.001 }, transcription: { seconds: 1 / 1024 } },
  priceVersion: 'test-1',
}
const use = (over: Partial<UsageInput>): UsageInput => ({
  requestId: crypto.randomUUID(),
  service: 'transcription',
  provider: 'mamute',
  payerUserId: payer,
  teamId: team,
  keySource: 'ours',
  units: { seconds: 512 },
  ok: true,
  at,
  ...over,
})
const bot = `bot-${run}`
const actor = `metering-actor-${run}`
const erasedPerson = new ObjectId().toHexString()
const deletedTeam = new ObjectId()
const missingTeam = new ObjectId().toHexString()
const mine = { payerUserId: { $in: [payer, other, gone] } }
const requests = () => db().collection<{ _id: string }>('account_deletion_requests')
const conversations = () => db().collection<{ sessionId: string }>('agent_conversations')

describe.skipIf(!mongoEnabled)('usage record with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await conversations().insertOne({ sessionId: bot, title: 'Bot de teste' } as never)
    await db()
      .collection('teams')
      .insertOne({ _id: deletedTeam, name: 'apagada', deletedAt: new Date() } as never)
  })

  afterAll(async () => {
    await usageEvents().deleteMany(mine)
    await db().collection<{ _id: string }>('account_deletion_requests').deleteOne({ _id: gone })
    await closeDb()
  })

  test('one event per request, however many times it is written', async () => {
    const once = use({ requestId: `dup-${run}` })

    await recordUsage(once, prices)
    await recordUsage({ ...once, units: { seconds: 9_999 } }, prices)

    const rows = await usageEvents()
      .find({ _id: `transcription:dup-${run}` })
      .toArray()

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ units: { seconds: 512 }, costUsd: 0.5, priceVersion: 'test-1' })
  })

  test('the month report sums per service and key, day, person, team and Bot', async () => {
    await recordUsage(
      use({ service: 'voice-live', provider: 'openai', keySource: 'own', units: { seconds: 60 } }),
      prices,
    )
    await recordUsage(
      use({ payerUserId: other, actorUserId: payer, botId: bot, ok: false }),
      prices,
    )

    const report = await meteringReport(MONTH, new Date('2001-03-10T00:00:00Z'))
    const transcription = report.services.find(
      (row) => row.service === 'transcription' && row.keySource === 'ours',
    )

    expect(report.months[0]).toBe('2001-03')
    expect(report.totals).toEqual({ events: 3, costUsd: 1, ownKeyEvents: 1 })
    expect(transcription).toMatchObject({
      events: 2,
      failed: 1,
      people: 2,
      units: { seconds: 1024 },
    })
    expect(report.services.find((row) => row.keySource === 'own')).toMatchObject({
      service: 'voice-live',
      costUsd: 0,
      unpriced: 0,
      units: { seconds: 60 },
    })
    expect(report.days).toEqual([{ day: '2001-02-03', events: 3, costUsd: 1 }])
    expect(new Set(report.payers.map((row) => row.id))).toEqual(new Set([other, payer]))
    expect(report.teams).toEqual([{ id: team, name: null, events: 3, costUsd: 1 }])
    expect(report.bots).toEqual([{ id: bot, name: 'Bot de teste', events: 1, costUsd: 0.5 }])
  })

  test('Bot read-aloud and opted-in live calls record counts under the Bot and payer', async () => {
    const now = new Date()
    const ticket = {
      userId: payer,
      teamId: team,
      sessionId: bot,
      provider: 'openai',
      model: 'live',
    } as const
    const summary = {
      seconds: 4,
      usageSeconds: 3,
      reason: 'hangup',
      droppedIn: 0,
      droppedOut: 0,
      unknown: 0,
    } as const
    const speech = `speech-${run}`
    const live = `live-${run}`
    const legacy = `legacy-${run}`

    await meterVoiceUse({
      requestId: speech,
      service: 'voice-speech',
      provider: 'xai',
      model: null,
      payerUserId: payer,
      teamId: team,
      botId: bot,
      units: { chars: 23 },
      at: now,
    })
    await meterVoiceCall({ ...ticket, id: live, botSettingsRevision: 'owned' }, summary, now)
    await meterVoiceCall({ ...ticket, id: legacy }, summary, now)

    const common = { payerUserId: payer, teamId: team, keySource: 'own' }

    expect(await usageEvents().findOne({ _id: `voice-speech:${speech}` })).toMatchObject({
      ...common,
      botId: bot,
      units: { chars: 23 },
    })
    expect(await usageEvents().findOne({ _id: `voice-live:${live}` })).toMatchObject({
      ...common,
      botId: bot,
      units: { seconds: 3 },
    })
    expect(await usageEvents().findOne({ _id: `voice-live:${legacy}` })).toMatchObject({
      ...common,
      botId: null,
      units: { seconds: 3 },
    })
  })

  test('an event written once the account deletion was asked for does not stay', async () => {
    await db().collection<{ _id: string }>('account_deletion_requests').insertOne({ _id: gone })
    await recordUsage(use({ payerUserId: gone }), prices)

    expect(await usageEvents().countDocuments({ payerUserId: gone })).toBe(0)
  })

  test('an event naming a person who asked or is gone is never kept, even when someone else pays', async () => {
    await requests().insertOne({ _id: actor })
    await recordUsage(use({ actorUserId: actor, requestId: `actor-${run}` }), prices)
    await recordUsage(use({ actorUserId: erasedPerson, requestId: `erased-${run}` }), prices)

    expect(
      await usageEvents().countDocuments({
        _id: { $in: [`transcription:actor-${run}`, `transcription:erased-${run}`] },
      }),
    ).toBe(0)
  })

  test('an event naming a deleted or missing team is never kept', async () => {
    await recordUsage(use({ teamId: deletedTeam.toHexString(), requestId: `team-${run}` }), prices)
    await recordUsage(use({ teamId: missingTeam, requestId: `team-gone-${run}` }), prices)

    expect(
      await usageEvents().countDocuments({
        _id: { $in: [`transcription:team-${run}`, `transcription:team-gone-${run}`] },
      }),
    ).toBe(0)
  })

  test('a Bot that is gone is dropped from the event, which is kept', async () => {
    await recordUsage(use({ botId: `gone-bot-${run}`, requestId: `bot-gone-${run}` }), prices)

    expect(await usageEvents().findOne({ _id: `transcription:bot-gone-${run}` })).toMatchObject({
      botId: null,
    })
  })

  test('an erasure racing the write never leaves an event naming the erased person', async () => {
    const racers = Array.from({ length: 20 }, (_, index) => `metering-actor-${run}-race-${index}`)

    await Promise.all(
      racers.map(async (person, index) => {
        const write = recordUsage(
          use({ actorUserId: person, requestId: `race-${run}-${index}` }),
          prices,
        )
        const erase = (async () => {
          await requests().insertOne({ _id: person })
          await usageEvents().deleteMany({
            $or: [{ payerUserId: person }, { actorUserId: person }],
          })
        })()

        await Promise.all([write, erase])
      }),
    )

    expect(await usageEvents().countDocuments({ actorUserId: { $in: racers } })).toBe(0)
  })

  test('erasing an account removes what it paid for and what it asked for', async () => {
    const entry = MEXERICA_TEAM_DATA.find((row) => row.collection === 'mexerica_usage_events')

    expect(entry?.expiresWithin).toBe('13 months')
    await entry?.eraseAccount?.(payer)

    expect(await usageEvents().countDocuments({ payerUserId: payer })).toBe(0)
    expect(await usageEvents().countDocuments({ actorUserId: payer })).toBe(0)
  })

  test('erasing a team removes its events', async () => {
    await recordUsage(use({ payerUserId: other }), prices)
    await MEXERICA_TEAM_DATA.find((row) => row.collection === 'mexerica_usage_events')?.eraseTeam?.(
      team,
    )

    expect(await usageEvents().countDocuments({ teamId: team })).toBe(0)
  })
})
