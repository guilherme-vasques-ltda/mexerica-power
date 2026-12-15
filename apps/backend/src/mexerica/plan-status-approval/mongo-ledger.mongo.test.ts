import { randomUUID } from 'node:crypto'
import { isIPv4 } from 'node:net'

import { expect, test } from 'bun:test'
import { MongoClient } from 'mongodb'

import { mongoLedger } from './mongo-ledger'

import type { Receipt } from './ledger'

const uri = process.env.TEST_MONGODB_URI
const time = Date.now()

function receipt(id: string): Receipt {
  return {
    _id: id,
    scope: {
      teamId: 'team',
      userId: 'owner',
      botId: 'bot',
      sessionId: 'chat',
      action: 'plugin_status',
      planId: 'plan',
      planRevision: 'revision',
      destination: 'connection',
      connectionVersion: 'version',
      permit: 'permit',
      ownerRevision: 'owner-v1',
      policyRevision: 'policy-v1',
    },
    scopeKey: 'scope',
    requestKey: `call-${id}`,
    version: 0,
    openedAt: time,
    waitUntil: time + 120_000,
    deleteAt: new Date(time + 86_400_000),
    uses: [],
  }
}

test.skipIf(!uri)('Mongo serializes consent, revocation and replay across receipts', async () => {
  if (!uri) throw new Error('Local test database required')
  const parsed = URL.parse(uri)

  if (
    parsed?.protocol !== 'mongodb:' ||
    !isIPv4(parsed.hostname) ||
    parsed.hostname.split('.')[0] !== '127' ||
    parsed.username ||
    parsed.password
  )
    throw new Error('Use a disposable local database without credentials')
  const client = new MongoClient(uri, { directConnection: true })
  const database = client.db(`test_plan_status_${randomUUID().replaceAll('-', '')}`)
  const ledger = mongoLedger(database.collection<Receipt>('receipts'))
  const first = receipt('first')
  const second = receipt('second')

  try {
    expect(await ledger.insert(first)).toBe(true)
    expect(await ledger.insert({ ...second, requestKey: first.requestKey })).toBe(false)
    expect(await ledger.insert(second)).toBe(true)

    const [consented, conflicting] = await Promise.all(
      [first, second].map((row) =>
        ledger.replace(row, {
          ...row,
          version: 1,
          answer: 'sevenDays',
          activeKey: 'scope',
          expiresAt: time + 10_000,
          decidedAt: time,
        }),
      ),
    )

    expect(consented).not.toBe(conflicting)
    const active = await ledger.get(consented ? first._id : second._id)
    const waiting = consented ? second : first
    const use = { key: 'exact-call', startedAt: time }

    if (!active) throw new Error('Missing accepted receipt')
    expect(await ledger.replace(active, { ...active, version: 2, uses: [use] })).toBe(true)
    expect(await ledger.replace(waiting, { ...waiting, version: 1, uses: [use] })).toBe(false)
    expect(await ledger.replace(active, { ...active, version: 2, revokedAt: time })).toBe(false)
    await ledger.clearExpired('scope', time + 10_000)
    expect(await ledger.get(active._id)).toMatchObject({ version: 3, uses: [use] })
    expect((await ledger.get(active._id))?.activeKey).toBeUndefined()
  } finally {
    try {
      await database.dropDatabase()
    } finally {
      await client.close()
    }
  }
})
