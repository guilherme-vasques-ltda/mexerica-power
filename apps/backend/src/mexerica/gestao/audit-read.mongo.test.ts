import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { gestaoAudit, recordGestaoEntry } from './audit'
import { readGestaoAudit } from './audit-read'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const op = `op-${tag}`
const T0 = new Date('2099-03-20T12:00:00Z')
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000)
const target = { kind: 'account' as const, id: '64b5f1c2e4b0a1d2c3e4f5ab' }

describe.skipIf(!mongoEnabled)('reading the access record', () => {
  beforeAll(async () => {
    await connectDb()
    for (let i = 0; i < 5; i++)
      await recordGestaoEntry({
        at: at(i),
        correlationId: `${tag}-${String(i)}`,
        operatorId: op,
        role: 'owner',
        action: i % 2 ? 'accounts.read' : 'overview.read',
        outcome: i === 4 ? 'refused' : 'allowed',
        ...(i === 1 ? { target } : {}),
      })
  })

  afterAll(async () => {
    await gestaoAudit().deleteMany({ operatorId: op })
    await closeDb()
  })

  test('newest first, a page at a time, without repeating or skipping', async () => {
    const first = await readGestaoAudit({ filter: { operatorId: op }, limit: 2 })
    const second = await readGestaoAudit({
      filter: { operatorId: op },
      limit: 2,
      before: first.nextCursor!,
    })
    const third = await readGestaoAudit({
      filter: { operatorId: op },
      limit: 2,
      before: second.nextCursor!,
    })
    const all = [...first.entries, ...second.entries, ...third.entries].map((e) => e.correlationId)

    expect(all).toEqual([4, 3, 2, 1, 0].map((i) => `${tag}-${String(i)}`))
    expect(third.nextCursor).toBeNull()
  })

  test('filters by action, outcome, target and period', async () => {
    const reads = await readGestaoAudit({ filter: { operatorId: op, action: 'accounts.read' } })
    const refused = await readGestaoAudit({ filter: { operatorId: op, outcome: 'refused' } })
    const about = await readGestaoAudit({ filter: { operatorId: op, target } })
    const window = await readGestaoAudit({ filter: { operatorId: op, from: at(1), to: at(3) } })

    expect(reads.entries).toHaveLength(2)
    expect(refused.entries.map((e) => e.correlationId)).toEqual([`${tag}-4`])
    expect(about.entries.map((e) => e.target)).toEqual([target])
    expect(window.entries.map((e) => e.correlationId)).toEqual([`${tag}-2`, `${tag}-1`])
  })

  test('a broken cursor is refused', async () => {
    await expect(readGestaoAudit({ before: 'nope' })).rejects.toThrow(RangeError)
  })

  test('only the chosen fields leave, even if the record grows a new one', async () => {
    await gestaoAudit().insertOne({
      at: at(9),
      correlationId: `${tag}-extra`,
      operatorId: op,
      role: 'owner',
      action: 'overview.read',
      outcome: 'allowed',
      secretField: 'should-not-leave',
    } as never)
    const page = await readGestaoAudit({ filter: { operatorId: op }, limit: 1 })

    expect(Object.keys(page.entries[0]!).sort((a, b) => a.localeCompare(b))).toEqual([
      'action',
      'at',
      'correlationId',
      'id',
      'operatorId',
      'outcome',
      'role',
    ])
    expect(JSON.stringify(page)).not.toContain('should-not-leave')
  })
})
