// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'
import { invalidateDerived } from '@/mexerica/memory-control/removal'

import { deleteMemoryItem, restoreMemoryItem } from './records-api-mutations'

import type { ClientSession } from 'mongodb'

type Doc = Record<string, unknown>

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a instanceof ObjectId && b instanceof ObjectId) return a.equals(b)
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()

  return false
}

function matchCond(actual: unknown, expected: unknown): boolean {
  if (
    expected &&
    typeof expected === 'object' &&
    !(expected instanceof ObjectId) &&
    !(expected instanceof Date)
  ) {
    const ops = expected as Record<string, unknown>

    if ('$exists' in ops) return Boolean(ops.$exists) === (actual !== undefined)
    if ('$ne' in ops) return !valuesEqual(actual, ops.$ne)
  }

  return valuesEqual(actual, expected)
}

function matches(doc: Doc, filter: Doc): boolean {
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$or') {
      if (!(v as Doc[]).some((branch) => matches(doc, branch))) return false
    } else if (!matchCond(doc[k], v)) {
      return false
    }
  }

  return true
}

class MemCollection {
  docs: Doc[] = []

  find(filter: Doc) {
    const rows = this.docs.filter((d) => matches(d, filter))

    return { toArray: () => Promise.resolve(rows) }
  }

  findOne(filter: Doc) {
    const hit = this.docs.find((d) => matches(d, filter)) ?? null

    return Promise.resolve(hit ? { ...hit } : null)
  }

  updateOne(
    filter: Doc,
    update: {
      $set?: Doc
      $unset?: Doc
      $inc?: Record<string, number>
      $setOnInsert?: Doc
    },
    opts?: { upsert?: boolean },
  ) {
    const idx = this.docs.findIndex((d) => matches(d, filter))

    if (idx === -1) {
      if (!opts?.upsert) return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
      const doc: Doc = { ...filter, ...(update.$setOnInsert ?? {}), ...(update.$set ?? {}) }

      for (const [k, delta] of Object.entries(update.$inc ?? {}))
        doc[k] = Number(doc[k] ?? 0) + delta
      this.docs.push(doc)

      return Promise.resolve({ matchedCount: 0, modifiedCount: 0, upsertedCount: 1 })
    }
    const unset = new Set(Object.keys(update.$unset ?? {}))
    const next: Doc = Object.fromEntries(
      Object.entries({ ...this.docs[idx], ...(update.$set ?? {}) }).filter(([k]) => !unset.has(k)),
    )

    for (const [k, delta] of Object.entries(update.$inc ?? {}))
      next[k] = Number(next[k] ?? 0) + delta
    this.docs[idx] = next

    return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
  }

  updateMany() {
    return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
  }

  deleteMany(filter: Doc) {
    let deleted = 0

    for (let i = this.docs.length - 1; i >= 0; i--) {
      if (matches(this.docs[i]!, filter)) {
        this.docs.splice(i, 1)
        deleted++
      }
    }

    return Promise.resolve({ deletedCount: deleted })
  }
}

const collections = new Map<string, MemCollection>()
const col = (name: string): MemCollection => {
  let c = collections.get(name)

  if (!c) {
    c = new MemCollection()
    collections.set(name, c)
  }

  return c
}

let txCount = 0

const fakeSession = { inTransaction: () => true } as unknown as ClientSession

useDb({
  withTransaction: async (body) => {
    txCount++

    return body(fakeSession)
  },
  db: () => ({ collection: col }),
})

const USER = 'user-1'
const TEAM = 'team-1'

beforeEach(() => {
  collections.clear()
  txCount = 0
})

describe('personal deleteMemoryItem / restoreMemoryItem pool fencing (MEP-908)', () => {
  test('personal delete runs in inMemoryPool, clears pending/candidate reviews, and preserves dismissed', async () => {
    const _id = new ObjectId()
    const memoryId = _id.toHexString()

    col('agent_memories').docs.push({
      _id,
      scope: 'personal',
      ownerUserId: USER,
      teamId: TEAM,
      text: 'Prefer short replies',
      revision: 0,
    })
    col('mexerica_memory_reviews').docs.push(
      { _id: 'p1', userId: USER, teamId: TEAM, memoryId, state: 'pending' },
      {
        _id: 'p2',
        userId: USER,
        teamId: TEAM,
        memoryId: 'other',
        otherId: memoryId,
        state: 'pending',
      },
      { _id: 'c1', userId: USER, teamId: TEAM, memoryId, state: 'candidate' },
      { _id: 'd1', userId: USER, teamId: TEAM, memoryId, state: 'dismissed' },
      { _id: 'unrelated', userId: USER, teamId: TEAM, memoryId: 'someone-else', state: 'pending' },
    )

    expect(
      await deleteMemoryItem(USER, memoryId.toUpperCase(), { teamId: TEAM, scope: 'personal' }),
    ).toBe(true)
    expect(txCount).toBe(1)
    expect(col('mexerica_memory_writes').docs).toHaveLength(1)
    expect(col('mexerica_memory_writes').docs[0]?.writes).toBe(1)
    expect(col('agent_memories').docs[0]?.revision).toBe(1)
    expect(col('agent_memories').docs[0]?.disabledAt).toBeInstanceOf(Date)
    expect(col('mexerica_memory_reviews').docs.map((d) => d._id)).toEqual(['d1', 'unrelated'])
  })

  test('personal restore runs in inMemoryPool, clears active reviews, and preserves dismissed', async () => {
    const _id = new ObjectId()
    const memoryId = _id.toHexString()

    col('agent_memories').docs.push({
      _id,
      scope: 'personal',
      ownerUserId: USER,
      teamId: TEAM,
      text: 'Prefer short replies',
      revision: 1,
      disabledAt: new Date(),
      disabledBy: USER,
    })
    col('mexerica_memory_reviews').docs.push(
      { _id: 'p1', userId: USER, teamId: TEAM, memoryId, state: 'pending' },
      { _id: 'd1', userId: USER, teamId: TEAM, memoryId, state: 'dismissed' },
    )

    expect(await restoreMemoryItem(USER, memoryId, { teamId: TEAM, scope: 'personal' })).toBe(true)
    expect(txCount).toBe(1)
    expect(col('mexerica_memory_writes').docs).toHaveLength(1)
    expect(col('agent_memories').docs[0]?.revision).toBe(2)
    expect(col('agent_memories').docs[0]?.disabledAt).toBeUndefined()
    expect(col('mexerica_memory_reviews').docs.map((d) => d._id)).toEqual(['d1'])
  })
})

describe('invalidateDerived dismissal retention (MEP-908)', () => {
  test('preserves dismissed reviews on non-forget revisions and purges them on permanent forget', async () => {
    const memoryId = new ObjectId().toHexString()

    col('mexerica_memory_reviews').docs.push(
      { _id: 'p1', userId: USER, teamId: TEAM, memoryId, state: 'pending' },
      { _id: 'c1', userId: USER, teamId: TEAM, memoryId, state: 'candidate' },
      { _id: 'd1', userId: USER, teamId: TEAM, memoryId, state: 'dismissed' },
    )

    await invalidateDerived(
      { userId: USER, teamId: TEAM, scope: 'personal', memoryId },
      fakeSession,
      false,
    )
    expect(col('mexerica_memory_reviews').docs.map((d) => d._id)).toEqual(['d1'])

    await invalidateDerived(
      { userId: USER, teamId: TEAM, scope: 'personal', memoryId },
      fakeSession,
      true,
    )
    expect(col('mexerica_memory_reviews').docs).toEqual([])
  })
})
