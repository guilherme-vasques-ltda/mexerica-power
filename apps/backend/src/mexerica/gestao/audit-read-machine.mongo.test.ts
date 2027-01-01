import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomBytes } from 'node:crypto'

import { closeDb, connectDb } from '@/lib/db'

import { gestaoAudit, recordGestaoEntry } from './audit'
import { readGestaoAudit } from './audit-read'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const first = '11111111-2222-4333-8444-555555555555'
const second = '66666666-7777-4888-8999-aaaaaaaaaaaa'

describe.skipIf(!enabled)('machine audit filter', () => {
  beforeAll(async () => {
    await connectDb()
    for (const [index, machineId] of [first, second].entries())
      await recordGestaoEntry({
        at: new Date('2099-03-20T12:00:00Z'),
        correlationId: `${tag}-${String(index)}`,
        operatorId: `operator-${tag}`,
        role: 'owner',
        action: 'stock.address.read',
        target: { kind: 'machine', id: machineId },
        outcome: index === 0 ? 'refused' : 'allowed',
      })
  })

  afterAll(async () => {
    await gestaoAudit().deleteMany({ operatorId: `operator-${tag}` })
    await closeDb()
  })

  test('returns only records for the requested machine', async () => {
    const page = await readGestaoAudit({
      filter: { operatorId: `operator-${tag}`, machineId: first },
    })

    expect(page.entries).toHaveLength(1)
    expect(page.entries[0]).toMatchObject({
      action: 'stock.address.read',
      outcome: 'refused',
      target: { kind: 'machine', id: first },
    })
  })
})
