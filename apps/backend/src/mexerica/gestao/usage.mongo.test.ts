import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { usageEvents } from '../metering/events'

import { usageOf } from './usage'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const NOW = new Date('2099-03-20T12:00:00Z')
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000)
const person = `p-${tag}`
const team = `t-${tag}`
const event = (n: number, fields: Record<string, unknown>) => ({
  _id: `${tag}-${String(n)}`,
  provider: 'x',
  model: null,
  payerUserId: person,
  actorUserId: null,
  teamId: team,
  botId: null,
  keySource: 'ours',
  units: {},
  status: 'ok',
  costUsd: 0.5,
  priceVersion: null,
  at: ago(1),
  ...fields,
})

describe.skipIf(!mongoEnabled)('usage of an account or a team', () => {
  beforeAll(async () => {
    await connectDb()
    await usageEvents().insertMany([
      event(1, { service: 'voice-live', units: { seconds: 30 } }),
      event(2, { service: 'voice-live', units: { seconds: 15 }, status: 'failed' }),
      event(3, { service: 'transcription', units: { seconds: 60 }, keySource: 'own' }),
      event(4, { service: 'voice-live', units: { seconds: 999 }, at: ago(31) }),
      event(5, {
        service: 'web-search',
        units: { queries: 1 },
        payerUserId: 'someone-else',
        teamId: team,
      }),
      event(6, { service: 'web-search', units: { queries: 1 }, teamId: 'other-team' }),
    ] as never)
  })

  afterAll(async () => {
    await usageEvents().deleteMany({ _id: { $regex: `^${tag}` } } as never)
    await db()
      .collection('mexerica_ai_gateway_counters')
      .deleteMany({ _id: { $regex: tag } } as never)
    await closeDb()
  })

  test("an account's last 30 days, by service and by whose key paid, with no cost", async () => {
    const usage = await usageOf({ kind: 'account', id: person }, NOW)

    expect(usage.since).toBe(ago(30).toISOString())
    expect(usage.services).toEqual([
      {
        service: 'transcription',
        keySource: 'own',
        requests: 1,
        failures: 0,
        units: { seconds: 60 },
      },
      {
        service: 'voice-live',
        keySource: 'ours',
        requests: 2,
        failures: 1,
        units: { seconds: 45 },
      },
      { service: 'web-search', keySource: 'ours', requests: 1, failures: 0, units: { queries: 1 } },
    ])
    expect(JSON.stringify(usage)).not.toContain('cost')
  })

  test("a team's usage counts everyone who paid for it, and nothing from other teams", async () => {
    const usage = await usageOf({ kind: 'team', id: team }, NOW)

    expect(usage.services.map((row) => [row.service, row.requests])).toEqual([
      ['transcription', 1],
      ['voice-live', 2],
      ['web-search', 1],
    ])
    expect(usage.includedAi).toBeNull()
  })

  test('the included AI today, when the server offers it', async () => {
    const before = { ...config.mexericaAiGateway }

    try {
      Object.assign(config.mexericaAiGateway, { enabled: false })
      expect((await usageOf({ kind: 'account', id: person }, NOW)).includedAi).toBeNull()
      Object.assign(config.mexericaAiGateway, {
        enabled: true,
        dailyRequestsPerPerson: 200,
        dailyTokensPerPerson: 5000,
      })
      await db()
        .collection<{ _id: string } & Record<string, unknown>>('mexerica_ai_gateway_counters')
        .insertOne({ _id: `${person}:2099-03-20`, count: 7, tokens: 1200, expiresAt: ago(-2) })
      expect((await usageOf({ kind: 'account', id: person }, NOW)).includedAi).toEqual({
        requestsToday: 7,
        requestLimit: 200,
        tokensToday: 1200,
        tokenLimit: 5000,
        resetsAt: '2099-03-21T00:00:00.000Z',
      })
    } finally {
      Object.assign(config.mexericaAiGateway, before)
    }
  })

  test('no usage recorded comes back empty, not as zeros invented', async () => {
    expect((await usageOf({ kind: 'account', id: `nobody-${tag}` }, NOW)).services).toEqual([])
  })
})
