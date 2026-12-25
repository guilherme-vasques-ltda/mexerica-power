// One row per account, connector and UTC day, with two counters. Never the tool, its arguments,
// its answer, the conversation, the team, or the name or address of a server.
import { config } from '@/config'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'

import { connectorOf, originOf } from './classify'

import type { ConnectorOrigin } from './classify'

const DAY_MS = 86_400_000
const WRITE_FAILED = new Error('connector_usage_write_failed')

export type ConnectorUse = {
  userId: string
  origin: ConnectorOrigin
  connector: string
  calls: number
  ok: boolean
}

export type ConnectorUsageDay = {
  _id: string
  /** YYYY-MM-DD, UTC. */
  day: string
  userId: string
  origin: ConnectorOrigin
  connector: string
  calls: number
  failures: number
  expiresAt: Date
}

export const connectorUsage = () =>
  db().collection<ConnectorUsageDay>('mexerica_connector_usage_daily')

export async function setupConnectorUsageIndexes() {
  await connectorUsage().createIndexes([
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: 'connector_usage_ttl' },
    { key: { day: 1 }, name: 'connector_usage_day' },
    { key: { userId: 1 }, name: 'connector_usage_account' },
  ])
}

/** Adds to the day's row. It never throws: a failure to write only loses the count. */
export async function recordConnectorUse(
  use: ConnectorUse,
  now = new Date(),
  retentionDays = config.mexericaConnectorUsage.retentionDays,
): Promise<void> {
  try {
    const userId = use.userId.toLowerCase()
    const day = now.toISOString().slice(0, 10)
    const origin = originOf(use.origin)
    const connector = connectorOf(use.connector)

    await connectorUsage().updateOne(
      { _id: `${day}:${userId}:${origin}:${connector}` },
      {
        $inc: { calls: use.ok ? use.calls : 0, failures: use.ok ? 0 : use.calls },
        $setOnInsert: {
          day,
          userId,
          origin,
          connector,
          expiresAt: new Date(Date.parse(day) + (retentionDays + 1) * DAY_MS),
        },
      },
      { upsert: true },
    )
  } catch {
    logError('connector_usage.write_failed', WRITE_FAILED)
  }
}

export const eraseAccountConnectorUsage = (userId: string) =>
  connectorUsage().deleteMany({ userId: userId.toLowerCase() })
