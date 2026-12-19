import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import type { Loop } from './store'

const rows = new Map<string, Loop>()
let raceHook: (() => void) | null = null

function matches(row: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    const actual = row[key]

    if (
      expected &&
      typeof expected === 'object' &&
      !(expected instanceof ObjectId) &&
      !(expected instanceof Date)
    ) {
      const ops = expected as Record<string, unknown>

      if ('$in' in ops && Array.isArray(ops.$in) && !ops.$in.includes(actual)) return false
      continue
    }
    if (actual instanceof ObjectId && expected instanceof ObjectId) {
      if (!actual.equals(expected)) return false
    } else if (actual instanceof Date && expected instanceof Date) {
      if (actual.getTime() !== expected.getTime()) return false
    } else if (actual !== expected) {
      return false
    }
  }

  return true
}

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name !== 'mexerica_loops') throw new Error(`unexpected collection ${name}`)

      return {
        findOne: (filter: Record<string, unknown>) =>
          Promise.resolve([...rows.values()].find((r) => matches(r as never, filter)) ?? null),
        findOneAndUpdate: (
          filter: Record<string, unknown>,
          update: { $set?: Partial<Loop>; $unset?: Record<string, string> },
        ) => {
          if (raceHook) raceHook()
          const found = [...rows.values()].find((r) => matches(r as never, filter))

          if (!found) return Promise.resolve(null)
          let next: Loop = { ...found, ...(update.$set ?? {}) }

          if (update.$unset) {
            next = Object.fromEntries(
              Object.entries(next).filter(([key]) => !(key in update.$unset!)),
            ) as Loop
          }
          rows.set(found._id.toHexString(), next)

          return Promise.resolve(next)
        },
        updateOne: () => Promise.resolve({ matchedCount: 0, modifiedCount: 0 }),
      }
    },
  }),
})

const { recordLoopVerdict, settleLoop } = await import('./service')

const scope = { userId: 'u1', teamId: 't1', sessionId: 's1' }

function makeLoop(): Loop {
  const _id = new ObjectId()
  const now = new Date('2026-12-19T12:00:00Z')

  return {
    _id,
    userId: scope.userId,
    teamId: scope.teamId,
    sessionId: scope.sessionId,
    requestedBy: scope.userId,
    reason: 'Monitorar PR',
    check: 'Verificar status',
    status: 'active',
    maxChecks: 8,
    checks: 1,
    deadlineAt: new Date('2026-12-26T12:00:00Z'),
    wakes: [],
    tokens: 0,
    createdAt: now,
    updatedAt: now,
  }
}

beforeEach(() => {
  rows.clear()
  raceHook = null
})

describe('loop verdict service', () => {
  test('recordLoopVerdict throws 409 loop_conflict when concurrent updates win both CAS attempts', async () => {
    const loop = makeLoop()

    rows.set(loop._id.toHexString(), loop)
    let tick = 1

    raceHook = () => {
      rows.set(loop._id.toHexString(), {
        ...loop,
        updatedAt: new Date(loop.updatedAt.getTime() + tick++ * 1000),
      })
    }

    await expect(
      recordLoopVerdict(scope, loop._id.toHexString(), '## Verdict\n- PR-1: OPEN'),
    ).rejects.toMatchObject({ code: 'loop_conflict' })
  })

  test('settleLoop records contract_violation when final note has a malformed Verdict section', async () => {
    const loop = makeLoop()

    rows.set(loop._id.toHexString(), loop)
    const settled = await settleLoop(
      scope,
      loop._id.toHexString(),
      'done',
      'Concluído\n\n## Verdict\nlinha invalida sem formato',
      new Date('2026-12-19T12:30:00Z'),
    )

    expect(settled.status).toBe('resolved')
    expect(settled.verdict?.parse).toBe('contract_violation')
    expect(settled.verdict?.items).toEqual([])
  })

  test('settleLoop throws 409 loop_conflict when both CAS attempts lose', async () => {
    const loop = makeLoop()

    rows.set(loop._id.toHexString(), loop)
    let tick = 1

    raceHook = () => {
      rows.set(loop._id.toHexString(), {
        ...loop,
        updatedAt: new Date(loop.updatedAt.getTime() + tick++ * 1000),
      })
    }

    await expect(settleLoop(scope, loop._id.toHexString(), 'done', 'ok')).rejects.toMatchObject({
      code: 'loop_conflict',
    })
  })
})
