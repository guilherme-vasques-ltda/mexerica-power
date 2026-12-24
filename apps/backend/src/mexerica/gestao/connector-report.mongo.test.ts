import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { actionLog } from '../composio-action-log'
import { composioConnections } from '../composio-connections'
import {
  connectorUsage,
  eraseAccountConnectorUsage,
  recordConnectorUse,
  setupConnectorUsageIndexes,
} from '../connector-usage/store'
import { CONNECTOR_USAGE_TEAM_DATA } from '../team-data/connector-usage-data'

import { accountCodeFor, connectorReport } from './connector-report'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date('2099-03-20T12:00:00Z')
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000)
const ANA = new ObjectId().toHexString()
const BIA = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const code = accountCodeFor(randomBytes(32))

const action = (
  ownerUserId: string,
  toolkit: string,
  days: number,
  outcome: 'started' | 'denied' | 'succeeded' | 'failed' = 'succeeded',
) => ({
  teamId: TEAM,
  connectionId: new ObjectId(),
  ownerUserId,
  botId: 'bot-private',
  toolkit,
  action: 'PRIVATE_ACTION',
  effects: null,
  outcome,
  at: ago(days),
})
const native = (userId: string, connector: string, days: number, ok = true, calls = 1) =>
  recordConnectorUse({ userId, origin: 'native', connector, calls, ok }, ago(days), 90)

async function clear() {
  await Promise.all([
    actionLog().deleteMany({}),
    connectorUsage().deleteMany({}),
    composioConnections().deleteMany({ teamId: TEAM }),
  ])
}

describe.skipIf(!mongoEnabled)('the connector report', () => {
  beforeAll(async () => {
    await connectDb()
    await setupConnectorUsageIndexes()
  })
  beforeEach(clear)
  afterAll(async () => {
    await clear()
    await closeDb()
  })

  test('with nothing recorded it says so, instead of a start date', async () => {
    const report = await connectorReport(30, NOW, code)

    expect(report.origins).toEqual([])
    expect(report.accounts).toEqual({ total: 0, rows: [] })
    expect(report.collection).toEqual({ counting: false, countedSince: null, pluginsSince: null })
  })

  test('repeated calls add up; an account counts once per connector and once per origin', async () => {
    await actionLog().insertMany([
      action(ANA, 'notion', 1),
      action(ANA, 'notion', 1),
      action(ANA.toUpperCase(), 'notion', 3),
      action(BIA, 'notion', 2),
      action(ANA, 'hubspot', 2),
      action(BIA, 'hubspot', 2, 'failed'),
      action(BIA, 'hubspot', 2, 'started'),
      action(BIA, 'hubspot', 2, 'denied'),
    ])
    const report = await connectorReport(30, NOW, code)

    expect(report.connectors).toEqual([
      {
        origin: 'plugins',
        connector: 'notion',
        calls: 4,
        failures: 0,
        accounts: 2,
        recurring: 1,
        connected: null,
      },
      {
        origin: 'plugins',
        connector: 'hubspot',
        calls: 1,
        failures: 2,
        accounts: 1,
        recurring: 0,
        connected: null,
      },
    ])
    expect(report.origins).toEqual([{ origin: 'plugins', calls: 5, failures: 2, accounts: 2 }])
    expect(report.accounts?.rows[0]).toEqual({
      code: code(ANA),
      calls: 4,
      activeDays: 3,
      lastDay: '2099-03-19',
      connectors: 2,
    })
    expect(report.collection.pluginsSince).toBe('2099-03-17')
  })

  test('the same service stays apart by origin, and the two sources of Plugins add up', async () => {
    await actionLog().insertOne(action(ANA, 'gmail', 1))
    await recordConnectorUse(
      { userId: ANA, origin: 'plugins', connector: 'gmail', calls: 1, ok: true },
      ago(1),
      90,
    )
    await native(ANA, 'gmail', 0)
    await native(ANA, 'gmail', 0, false)
    const { connectors, collection } = await connectorReport(7, NOW, null)

    expect(connectors.map((row) => [row.origin, row.connector, row.calls, row.accounts])).toEqual([
      ['plugins', 'gmail', 2, 1],
      ['native', 'gmail', 1, 1],
    ])
    expect(connectors[1]?.failures).toBe(1)
    expect(collection.countedSince).toBe('2099-03-19')
  })

  test('the period takes whole days: today and the ones before it', async () => {
    for (const days of [0, 6, 7, 29, 30, 89, 90]) await native(ANA, 'linear', days)
    const calls = async (days: 7 | 30 | 90) =>
      (await connectorReport(days, NOW, null)).origins[0]?.calls

    expect([await calls(7), await calls(30), await calls(90)]).toEqual([2, 4, 6])
  })

  test('a live connection without a call shows as connected, never as use', async () => {
    const row = { teamId: TEAM, space: 'personal', toolkit: 'notion', status: 'active' }

    await composioConnections().insertMany([
      { ...row, userId: ANA, composioAccountId: `ca_${TEAM}1` },
      { ...row, userId: ANA, composioAccountId: `ca_${TEAM}2` },
      { ...row, userId: BIA, composioAccountId: `ca_${TEAM}3`, status: 'needs_reconnect' },
    ] as never)
    const report = await connectorReport(30, NOW, code)

    expect(report.connectors).toContainEqual({
      origin: 'plugins',
      connector: 'notion',
      calls: 0,
      failures: 0,
      accounts: 0,
      recurring: 0,
      connected: 1,
    })
    expect(report.accounts?.total).toBe(0)
  })

  test('no id, tool, team, Bot, or name someone typed is stored or answered', async () => {
    await actionLog().insertMany([action(ANA, 'custom_acme_secret', 1), action(BIA, 'x y@z', 1)])
    await recordConnectorUse(
      { userId: BIA, origin: 'mcp', connector: 'https://mcp.acme.test/secret', calls: 1, ok: true },
      NOW,
      90,
    )
    const stored = await connectorUsage().find({}).toArray()
    const answer = JSON.stringify(await connectorReport(30, NOW, code))

    expect(new Set(Object.keys(stored[0]!))).toEqual(
      new Set(['_id', 'calls', 'connector', 'day', 'expiresAt', 'failures', 'origin', 'userId']),
    )
    expect(JSON.stringify(stored)).not.toContain('acme')
    for (const value of [ANA, BIA, TEAM, 'acme', 'bot-private', 'PRIVATE_ACTION', '@'])
      expect(answer).not.toContain(value)
    expect(answer).toContain('"custom"')
    expect(answer).toContain('"unknown"')
  })

  test('a day keeps one row per account and connector, dated to expire, and goes with the account', async () => {
    await Promise.all(Array.from({ length: 5 }, () => native(ANA, 'linear', 0)))
    await native(BIA, 'linear', 0)
    const rows = await connectorUsage().find({ userId: ANA }).toArray()

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ calls: 5, expiresAt: new Date('2099-06-19T00:00:00.000Z') })
    await eraseAccountConnectorUsage(ANA.toUpperCase())
    expect(await connectorUsage().distinct('userId')).toEqual([BIA])
  })

  test('a call that ends after its account was erased leaves no row behind', async () => {
    const receipts = db().collection<{ _id: string; erasedAt?: Date }>('mexerica_data_erasures')

    await receipts.insertOne({ _id: `account:${ANA}`, erasedAt: NOW })
    await receipts.insertOne({ _id: `account:${BIA}` })
    await native(ANA, 'linear', 0)
    await native(BIA, 'linear', 0)
    try {
      await CONNECTOR_USAGE_TEAM_DATA[0]?.sweep?.(NOW)
      expect(await connectorUsage().distinct('userId')).toEqual([BIA])
    } finally {
      await receipts.deleteMany({ _id: { $in: [`account:${ANA}`, `account:${BIA}`] } })
    }
  })
})
