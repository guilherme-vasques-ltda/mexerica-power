// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'
import { invalidateDerived } from '@/mexerica/memory-control/removal'

import { deleteMemoryItem, restoreMemoryItem } from './records-api-mutations'
import { createMemoryRecord } from './store/records'
import { createReviewControls } from './store/reviews'

import type { Quote } from '@/mexerica/memory-control/evidence'
import type { ClientSession } from 'mongodb'

type Doc = Record<string, unknown>
type TxSession = ClientSession & {
  heldLocks: Set<string>
  releaseLocks: (() => void)[]
  undo: (() => void)[]
}

const now = new Date('2026-10-01T12:00:00.000Z')
const t = (offsetMs: number) => new Date(now.getTime() + offsetMs)

function cloneValue<T>(value: T): T {
  if (value instanceof ObjectId) return new ObjectId(value.toHexString()) as T
  if (value instanceof Date) return new Date(value.getTime()) as T
  if (Array.isArray(value)) return (value as unknown[]).map((item) => cloneValue(item)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, cloneValue(v)]),
    ) as T
  }

  return value
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a instanceof ObjectId && b instanceof ObjectId) return a.equals(b)
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => valuesEqual(v, b[i]))
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const left = a as Record<string, unknown>
    const right = b as Record<string, unknown>
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)

    return (
      leftKeys.length === rightKeys.length && leftKeys.every((k) => valuesEqual(left[k], right[k]))
    )
  }

  return false
}

function compareLt(actual: unknown, val: unknown): boolean {
  if (actual instanceof ObjectId && val instanceof ObjectId)
    return actual.toHexString() < val.toHexString()
  if (actual instanceof Date && val instanceof Date) return actual.getTime() < val.getTime()
  if (typeof actual === 'string' && typeof val === 'string') return actual < val

  return false
}

function matchOp(actual: unknown, op: string, val: unknown): boolean {
  switch (op) {
    case '$exists':
      return Boolean(val) === (actual !== undefined)
    case '$ne':
      return !valuesEqual(actual, val)
    case '$in':
      return (val as unknown[]).some((item) => valuesEqual(actual, item))
    case '$nin':
      return !(val as unknown[]).some((item) => valuesEqual(actual, item))
    case '$lt':
      return compareLt(actual, val)
    case '$type':
      return val !== 'string' || typeof actual === 'string'
    default:
      throw new Error(`Unsupported filter operator: ${op}`)
  }
}

function matchCond(actual: unknown, expected: unknown): boolean {
  if (
    expected &&
    typeof expected === 'object' &&
    !(expected instanceof ObjectId) &&
    !(expected instanceof Date) &&
    !Array.isArray(expected)
  ) {
    const ops = expected as Record<string, unknown>
    const keys = Object.keys(ops)

    if (keys.length > 0 && keys.every((k) => k.startsWith('$')))
      return Object.entries(ops).every(([op, val]) => matchOp(actual, op, val))
  }

  return valuesEqual(actual, expected)
}

function matches(doc: Doc, filter: Doc): boolean {
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$and') {
      if (!(v as Doc[]).every((branch) => matches(doc, branch))) return false
    } else if (k === '$or') {
      if (!(v as Doc[]).some((branch) => matches(doc, branch))) return false
    } else if (!matchCond(doc[k], v)) {
      return false
    }
  }

  return true
}

function compareValues(av: unknown, bv: unknown): number {
  if (av instanceof ObjectId && bv instanceof ObjectId)
    return av.toHexString().localeCompare(bv.toHexString())
  if (av instanceof Date && bv instanceof Date) return av.getTime() - bv.getTime()
  if (typeof av === 'string' && typeof bv === 'string') {
    if (av < bv) return -1
    if (av > bv) return 1
  }

  return 0
}

/** Per-document write lock map, matching MongoDB's pool counter lock in inMemoryPool. */
const docLocks = new Map<string, Promise<void>>()

async function acquireDocLock(lockKey: string, session?: ClientSession) {
  const tx = session as TxSession | undefined

  if (!tx || tx.heldLocks.has(lockKey)) return
  const prev = docLocks.get(lockKey) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = prev.then(() => gate)

  docLocks.set(lockKey, tail)
  await prev
  tx.heldLocks.add(lockKey)
  tx.releaseLocks.push(() => {
    release()
    if (docLocks.get(lockKey) === tail) docLocks.delete(lockKey)
  })
}

class MemCollection {
  docs: Doc[] = []
  beforeUpdateOne?: (filter: Doc) => Promise<void> | void

  constructor(private readonly name: string) {}

  find(filter: Doc) {
    let sortSpec: Record<string, 1 | -1> | undefined
    let limitVal: number | undefined

    const cursor = {
      sort: (spec: Record<string, 1 | -1>) => {
        sortSpec = spec

        return cursor
      },
      limit: (n: number) => {
        limitVal = n

        return cursor
      },
      toArray: () => {
        let rows = this.docs.filter((d) => matches(d, filter)).map((d) => cloneValue(d))

        if (sortSpec) {
          const entries = Object.entries(sortSpec)

          rows = rows.sort((a, b) => {
            for (const [field, dir] of entries) {
              const cmp = compareValues(a[field], b[field])

              if (cmp !== 0) return dir === -1 ? -cmp : cmp
            }

            return 0
          })
        }
        if (limitVal !== undefined) rows = rows.slice(0, limitVal)

        return Promise.resolve(rows)
      },
    }

    return cursor
  }

  findOne(filter: Doc) {
    const hit = this.docs.find((d) => matches(d, filter)) ?? null

    return Promise.resolve(hit ? cloneValue(hit) : null)
  }

  async updateOne(
    filter: Doc,
    update: {
      $set?: Doc
      $unset?: Doc
      $inc?: Record<string, number>
      $setOnInsert?: Doc
    },
    opts?: { upsert?: boolean; session?: ClientSession },
  ) {
    if (this.name === 'mexerica_memory_writes' && typeof filter._id === 'string')
      await acquireDocLock(`${this.name}:${filter._id}`, opts?.session)
    await this.beforeUpdateOne?.(filter)
    const tx = opts?.session as TxSession | undefined
    const idx = this.docs.findIndex((d) => matches(d, filter))

    if (idx === -1) {
      if (!opts?.upsert) return { matchedCount: 0, modifiedCount: 0 }
      const doc: Doc = { ...filter, ...(update.$setOnInsert ?? {}), ...(update.$set ?? {}) }

      for (const [k, delta] of Object.entries(update.$inc ?? {}))
        doc[k] = Number(doc[k] ?? 0) + delta
      const stored = cloneValue(doc)

      this.docs.push(stored)
      tx?.undo.push(() => {
        const pos = this.docs.findIndex((d) => valuesEqual(d._id, stored._id))

        if (pos !== -1) this.docs.splice(pos, 1)
      })

      return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 }
    }
    const before = cloneValue(this.docs[idx]!)
    const unset = new Set(Object.keys(update.$unset ?? {}))
    const next: Doc = Object.fromEntries(
      Object.entries({ ...cloneValue(this.docs[idx]!), ...(update.$set ?? {}) }).filter(
        ([k]) => !unset.has(k),
      ),
    )

    for (const [k, delta] of Object.entries(update.$inc ?? {}))
      next[k] = Number(next[k] ?? 0) + delta
    this.docs[idx] = next
    tx?.undo.push(() => {
      const pos = this.docs.findIndex((d) => valuesEqual(d._id, before._id))

      if (pos !== -1) this.docs[pos] = cloneValue(before)
    })

    return { matchedCount: 1, modifiedCount: 1 }
  }

  insertOne(doc: Doc, opts?: { session?: ClientSession }) {
    const tx = opts?.session as TxSession | undefined
    const stored = cloneValue(doc)

    this.docs.push(stored)
    tx?.undo.push(() => {
      const pos = this.docs.findIndex((d) => valuesEqual(d._id, stored._id))

      if (pos !== -1) this.docs.splice(pos, 1)
    })

    return Promise.resolve({ insertedId: stored._id })
  }

  updateMany() {
    return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
  }

  deleteMany(filter: Doc, opts?: { session?: ClientSession }) {
    const tx = opts?.session as TxSession | undefined
    const removed: Doc[] = []

    for (let i = this.docs.length - 1; i >= 0; i--) {
      if (matches(this.docs[i]!, filter)) {
        removed.push(cloneValue(this.docs[i]!))
        this.docs.splice(i, 1)
      }
    }
    if (removed.length) {
      tx?.undo.push(() => {
        for (const item of removed) this.docs.push(cloneValue(item))
      })
    }

    return Promise.resolve({ deletedCount: removed.length })
  }
}

const collections = new Map<string, MemCollection>()
const col = (name: string): MemCollection => {
  let c = collections.get(name)

  if (!c) {
    c = new MemCollection(name)
    collections.set(name, c)
  }

  return c
}

let txCount = 0

function makeTxSession(): TxSession {
  return {
    inTransaction: () => true,
    heldLocks: new Set<string>(),
    releaseLocks: [],
    undo: [],
  } as unknown as TxSession
}

useDb({
  withTransaction: async (body) => {
    txCount++
    const session = makeTxSession()

    try {
      return await body(session)
    } catch (error) {
      for (let i = session.undo.length - 1; i >= 0; i--) session.undo[i]!()
      throw error
    } finally {
      for (const release of session.releaseLocks) release()
    }
  },
  db: () => ({ collection: col }),
})

const USER = 'user-1'
const TEAM = 'team-1'

function makeQuote(text: string, sessionId = 'sess-1', at = t(-10_000)): Quote {
  return {
    pointer: { id: new ObjectId(), hash: `hash-${text}-${sessionId}-${String(at.getTime())}` },
    sessionId,
    at,
    text,
  }
}

beforeEach(() => {
  collections.clear()
  docLocks.clear()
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

  test('real deleteMemoryItem serializes on the shared inMemoryPool barrier against an in-flight scan()', async () => {
    const _id = new ObjectId()
    const memoryId = _id.toHexString()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]

    col('mexerica_memory_controls').docs.push({
      _id: 'setting-1',
      userId: USER,
      teamId: TEAM,
      revision: 1,
      paused: false,
      reviewEnabled: true,
      ignoredSources: [],
      temporaryTasks: [],
      nextReview: t(-1_000),
      reviewSeq: 1,
    })
    col('agent_memories').docs.push({
      _id,
      scope: 'personal',
      ownerUserId: USER,
      teamId: TEAM,
      type: 'fact',
      source: 'save_memory',
      conversationId: 'sess-1',
      text: 'Idioma: inglês',
      categories: [],
      revision: 0,
      createdAt: t(-10_000),
      updatedAt: t(-10_000),
    })

    let reachedScanInsert!: () => void
    const scanAtInsert = new Promise<void>((resolve) => {
      reachedScanInsert = resolve
    })
    let releaseScanInsert!: () => void
    const allowScanInsert = new Promise<void>((resolve) => {
      releaseScanInsert = resolve
    })
    let deleteTouchedMemory = false

    col('mexerica_memory_reviews').beforeUpdateOne = async () => {
      reachedScanInsert()
      await allowScanInsert
    }
    col('agent_memories').beforeUpdateOne = () => {
      deleteTouchedMemory = true
    }

    const controls = createReviewControls({
      now: () => now,
      getTeamMembership: () => Promise.resolve({ role: 'ADMINISTRATOR' } as never),
      collectQuotes: () => Promise.resolve(quotes),
    })
    const scanPromise = controls.scan({ userId: USER, teamId: TEAM })

    await scanAtInsert
    // Invoke the REAL production deleteMemoryItem while scan() holds the pool lock.
    const deletePromise = deleteMemoryItem(USER, memoryId, { teamId: TEAM, scope: 'personal' })

    // Pool barrier blocks real deleteMemoryItem until scan()'s transaction commits.
    await Promise.resolve()
    expect(deleteTouchedMemory).toBe(false)
    releaseScanInsert()
    const [, deleted] = await Promise.all([scanPromise, deletePromise])

    expect(deleted).toBe(true)
    expect(deleteTouchedMemory).toBe(true)
    expect(col('agent_memories').docs[0]?.disabledAt).toBeInstanceOf(Date)
    expect(col('agent_memories').docs[0]?.revision).toBe(1)
    // deleteMemoryItem ran after scan() committed and cleared the just-inserted pending proposal.
    expect(col('mexerica_memory_reviews').docs).toEqual([])
  })

  test('real deleteMemoryItem completing during scan() read phase prevents scan() from writing any proposal', async () => {
    const _id = new ObjectId()
    const memoryId = _id.toHexString()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]

    col('mexerica_memory_controls').docs.push({
      _id: 'setting-1',
      userId: USER,
      teamId: TEAM,
      revision: 1,
      paused: false,
      reviewEnabled: true,
      ignoredSources: [],
      temporaryTasks: [],
      nextReview: t(-1_000),
      reviewSeq: 1,
    })
    col('agent_memories').docs.push({
      _id,
      scope: 'personal',
      ownerUserId: USER,
      teamId: TEAM,
      type: 'fact',
      source: 'save_memory',
      conversationId: 'sess-1',
      text: 'Idioma: inglês',
      categories: [],
      revision: 0,
      createdAt: t(-10_000),
      updatedAt: t(-10_000),
    })

    const controls = createReviewControls({
      now: () => now,
      getTeamMembership: () => Promise.resolve({ role: 'ADMINISTRATOR' } as never),
      collectQuotes: async () => {
        expect(await deleteMemoryItem(USER, memoryId, { teamId: TEAM, scope: 'personal' })).toBe(
          true,
        )

        return quotes
      },
    })

    await controls.scan({ userId: USER, teamId: TEAM })
    expect(col('agent_memories').docs[0]?.disabledAt).toBeInstanceOf(Date)
    expect(col('mexerica_memory_reviews').docs).toEqual([])
  })
})

describe('invalidateDerived dismissal retention (MEP-908)', () => {
  test('preserves dismissed reviews on non-forget revisions and purges them on permanent forget', async () => {
    const memoryId = new ObjectId().toHexString()
    const fakeSession = makeTxSession()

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

  test('createMemoryRecord supersede retire invalidates active reviews in the same transaction while keeping dismissed', async () => {
    const targetId = new ObjectId()
    const targetHex = targetId.toHexString()

    col('agent_memories').docs.push({
      _id: targetId,
      scope: 'personal',
      ownerUserId: USER,
      teamId: TEAM,
      type: 'fact',
      source: 'save_memory',
      conversationId: 'sess-1',
      text: 'Old preference',
      categories: [],
      revision: 0,
      createdAt: t(-10_000),
      updatedAt: t(-10_000),
    })
    col('mexerica_memory_reviews').docs.push(
      { _id: 'p1', userId: USER, teamId: TEAM, memoryId: targetHex, state: 'pending' },
      { _id: 'c1', userId: USER, teamId: TEAM, memoryId: targetHex, state: 'candidate' },
      { _id: 'd1', userId: USER, teamId: TEAM, memoryId: targetHex, state: 'dismissed' },
    )

    const saved = await createMemoryRecord({
      scope: 'personal',
      ownerUserId: USER,
      teamId: TEAM,
      type: 'fact',
      source: 'save_memory',
      conversationId: 'sess-1',
      text: 'Updated preference',
      supersedes: targetHex,
    })

    expect(saved.ok).toBe(true)
    expect(
      col('agent_memories').docs.find((d) => valuesEqual(d._id, targetId))?.disabledAt,
    ).toBeInstanceOf(Date)
    expect(col('mexerica_memory_reviews').docs.map((d) => d._id)).toEqual(['d1'])
  })
})
