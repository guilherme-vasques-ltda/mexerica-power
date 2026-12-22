// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { reviewDue } from '@/mexerica/memory-control/scheduler'

import { proposalId, propose, similarDraft } from './proposals-review'
import { createReviewControls } from './reviews'
import { wasClosed } from './reviews-scan'

import type { Proposal } from './proposals-review'
import type { ReviewDeps } from './reviews'
import type { AgentMemoryRecord } from '../types'
import type { Quote } from '@/mexerica/memory-control/evidence'
import type { Owner, Preferences, Setting } from '@/mexerica/memory-control/settings'
import type { ClientSession } from 'mongodb'

const now = new Date('2026-10-01T12:00:00.000Z')
const t = (offsetMs: number) => new Date(now.getTime() + offsetMs)
const owner: Owner = { userId: 'user-1', teamId: 'team-1' }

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

function compareLte(actual: unknown, val: unknown): boolean {
  if (actual instanceof ObjectId && val instanceof ObjectId)
    return actual.toHexString() <= val.toHexString()
  if (actual instanceof Date && val instanceof Date) return actual.getTime() <= val.getTime()
  if (typeof actual === 'string' && typeof val === 'string') return actual <= val

  return false
}

function matchOperator(actual: unknown, op: string, val: unknown): boolean {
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
    case '$lte':
      return compareLte(actual, val)
    case '$type':
      return val !== 'string' || typeof actual === 'string'
    default:
      throw new Error(`Unsupported filter operator: ${op}`)
  }
}

function matchCondition(actual: unknown, expected: unknown): boolean {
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
      return Object.entries(ops).every(([op, val]) => matchOperator(actual, op, val))
  }

  return valuesEqual(actual, expected)
}

function matchesFilter(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(filter)) {
    if (k === '$or') {
      if (!(v as Record<string, unknown>[]).some((branch) => matchesFilter(doc, branch)))
        return false
    } else if (!matchCondition(doc[k], v)) {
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

type TxSession = ClientSession & { undo?: (() => void)[] }

function recordUndo(session: unknown, fn: () => void) {
  const tx = session as TxSession | undefined

  tx?.undo?.push(fn)
}

type UpdateDoc = {
  $set?: Record<string, unknown>
  $unset?: Record<string, unknown>
  $inc?: Record<string, number>
  $setOnInsert?: Record<string, unknown>
}

function applyDocUpdate<T extends Record<string, unknown>>(doc: T, update: UpdateDoc): T {
  const unsetKeys = new Set(Object.keys(update.$unset ?? {}))
  const next: Record<string, unknown> = Object.fromEntries(
    Object.entries({ ...cloneValue(doc), ...(update.$set ?? {}) }).filter(
      ([k]) => !unsetKeys.has(k),
    ),
  )

  if (update.$inc) {
    for (const [k, delta] of Object.entries(update.$inc)) {
      next[k] = Number(next[k] ?? 0) + delta
    }
  }

  return next as T
}

function makeFakeCollection<T extends Record<string, unknown>>(
  initial: T[] = [],
  hooks: {
    beforeQueueUpdate?: () => Promise<void> | void
    beforeFind?: () => Promise<void> | void
  } = {},
) {
  const docs: T[] = initial.map((d) => cloneValue(d))

  return {
    docs,
    findOne: (filter: Record<string, unknown>) => {
      const hit = docs.find((d) => matchesFilter(d, filter))

      return Promise.resolve(hit ? cloneValue(hit) : null)
    },
    find: (filter: Record<string, unknown>) => {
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
        toArray: async () => {
          await hooks.beforeFind?.()
          let matched = docs.filter((d) => matchesFilter(d, filter)).map((d) => cloneValue(d))

          if (sortSpec) {
            const entries = Object.entries(sortSpec)

            matched = matched.sort((a, b) => {
              for (const [field, dir] of entries) {
                const cmp = compareValues(a[field], b[field])

                if (cmp !== 0) return dir === -1 ? -cmp : cmp
              }

              return 0
            })
          }
          if (limitVal !== undefined) matched = matched.slice(0, limitVal)

          return matched
        },
      }

      return cursor
    },
    findOneAndUpdate: (
      filter: Record<string, unknown>,
      update: UpdateDoc,
      opts?: { sort?: Record<string, 1 | -1>; returnDocument?: 'before' | 'after' },
    ) => {
      let candidates = docs.filter((d) => matchesFilter(d, filter))

      if (opts?.sort) {
        const entries = Object.entries(opts.sort)

        candidates = [...candidates].sort((a, b) => {
          for (const [field, dir] of entries) {
            const cmp = compareValues(a[field], b[field])

            if (cmp !== 0) return dir === -1 ? -cmp : cmp
          }

          return 0
        })
      }
      const target = candidates[0]

      if (!target) return Promise.resolve(null)
      const idx = docs.indexOf(target)
      const before = cloneValue(target)
      const after = applyDocUpdate(target, update)

      docs[idx] = after

      return Promise.resolve(opts?.returnDocument === 'after' ? cloneValue(after) : before)
    },
    updateOne: async (
      filter: Record<string, unknown>,
      update: UpdateDoc,
      opts?: { upsert?: boolean; session?: ClientSession },
    ) => {
      await hooks.beforeQueueUpdate?.()
      const idx = docs.findIndex((d) => matchesFilter(d, filter))

      if (idx === -1) {
        if (!opts?.upsert) return { matchedCount: 0, modifiedCount: 0 }
        const inserted: Record<string, unknown> = {
          ...filter,
          ...(update.$setOnInsert ?? {}),
          ...(update.$set ?? {}),
        }

        if (update.$inc) {
          for (const [k, delta] of Object.entries(update.$inc)) {
            inserted[k] = Number(inserted[k] ?? 0) + delta
          }
        }
        const stored = cloneValue(inserted) as T

        docs.push(stored)
        recordUndo(opts.session, () => {
          const pos = docs.findIndex((d) => valuesEqual(d._id, stored._id))

          if (pos !== -1) docs.splice(pos, 1)
        })

        return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 }
      }
      const before = cloneValue(docs[idx]!)

      docs[idx] = applyDocUpdate(docs[idx]!, update)
      recordUndo(opts?.session, () => {
        const pos = docs.findIndex((d) => valuesEqual(d._id, before._id))

        if (pos !== -1) docs[pos] = cloneValue(before)
      })

      return { matchedCount: 1, modifiedCount: 1 }
    },
    deleteOne: (filter: Record<string, unknown>, opts?: { session?: ClientSession }) => {
      const idx = docs.findIndex((d) => matchesFilter(d, filter))

      if (idx === -1) return Promise.resolve({ deletedCount: 0 })
      const [removed] = docs.splice(idx, 1)

      if (removed) {
        const saved = cloneValue(removed)

        recordUndo(opts?.session, () => {
          docs.push(cloneValue(saved))
        })
      }

      return Promise.resolve({ deletedCount: 1 })
    },
    deleteMany: (filter: Record<string, unknown>, opts?: { session?: ClientSession }) => {
      const removed: T[] = []

      for (let i = docs.length - 1; i >= 0; i--) {
        if (matchesFilter(docs[i]!, filter)) {
          removed.push(cloneValue(docs[i]!))
          docs.splice(i, 1)
        }
      }
      if (removed.length) {
        recordUndo(opts?.session, () => {
          for (const item of removed) docs.push(cloneValue(item))
        })
      }

      return Promise.resolve({ deletedCount: removed.length })
    },
  }
}

function makeRecord(overrides: Partial<AgentMemoryRecord> = {}): AgentMemoryRecord {
  return {
    _id: new ObjectId(),
    scope: 'personal',
    ownerUserId: owner.userId,
    teamId: owner.teamId,
    type: 'fact',
    text: 'Idioma: inglês',
    categories: [],
    source: 'save_memory',
    conversationId: 'sess-1',
    revision: 0,
    createdAt: t(-10_000),
    updatedAt: t(-10_000),
    ...overrides,
  }
}

function makeQuote(text: string, sessionId = 'sess-1', at = t(-10_000)): Quote {
  return {
    pointer: { id: new ObjectId(), hash: `hash-${text}-${sessionId}-${String(at.getTime())}` },
    sessionId,
    at,
    text,
  }
}

function makeSetting(overrides: Partial<Setting> = {}): Setting {
  return {
    _id: 'setting-1',
    userId: owner.userId,
    teamId: owner.teamId,
    revision: 1,
    paused: false,
    reviewEnabled: true,
    ignoredSources: [],
    temporaryTasks: [],
    nextReview: t(-1_000),
    reviewSeq: 1,
    ...overrides,
  }
}

function buildHarness(opts: {
  memories: AgentMemoryRecord[]
  quotes: Quote[]
  setting?: Setting
  proposals?: Proposal[]
  member?: boolean
  onCollectQuotes?: () => Promise<void> | void
  onVerifiedQuotes?: () => Promise<void> | void
  onQueueFind?: () => Promise<void> | void
  onQueueUpdate?: () => Promise<void> | void
  onSettingsUpdate?: () => Promise<void> | void
  onRevise?: (change: unknown) => void
}) {
  const memoriesCol = makeFakeCollection<AgentMemoryRecord>(opts.memories)
  const settingsCol = makeFakeCollection<Setting>([opts.setting ?? makeSetting()], {
    beforeQueueUpdate: opts.onSettingsUpdate,
  })
  const queueCol = makeFakeCollection<Proposal>(opts.proposals ?? [], {
    beforeFind: opts.onQueueFind,
    beforeQueueUpdate: opts.onQueueUpdate,
  })
  let isMember = opts.member ?? true
  let poolTxCount = 0
  const reviseCalls: unknown[] = []
  const poolLocks = new Map<string, Promise<void>>()

  /** Simulates MongoDB pool-counter serialization + per-transaction rollback. */
  const inMemoryPool: ReviewDeps['inMemoryPool'] = async (pool, operation) => {
    poolTxCount++
    const key = `${pool.scope}:${pool.userId ?? ''}:${pool.teamId ?? ''}:${pool.restrictedToSessionId ?? ''}`
    const prev = poolLocks.get(key) ?? Promise.resolve()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const tail = prev.then(() => gate)

    poolLocks.set(key, tail)
    await prev
    const undo: (() => void)[] = []
    const session = { undo } as TxSession

    try {
      return await operation(session)
    } catch (error) {
      for (let i = undo.length - 1; i >= 0; i--) undo[i]!()
      throw error
    } finally {
      release()
      if (poolLocks.get(key) === tail) poolLocks.delete(key)
    }
  }

  const deps: Partial<ReviewDeps> = {
    agentMemories: () => memoriesCol as unknown as ReturnType<ReviewDeps['agentMemories']>,
    settings: () => settingsCol as unknown as ReturnType<ReviewDeps['settings']>,
    queue: () => queueCol as unknown as ReturnType<ReviewDeps['queue']>,
    now: () => now,
    getTeamMembership: () =>
      Promise.resolve(isMember ? ({ role: 'ADMINISTRATOR' } as never) : null),
    preferences: (): Promise<Preferences> => {
      const row = settingsCol.docs[0]

      return Promise.resolve({
        revision: row?.revision ?? 0,
        paused: row?.paused ?? false,
        reviewEnabled: row?.reviewEnabled ?? false,
        ignoredSources: row?.ignoredSources ? [...row.ignoredSources] : [],
        temporaryTasks: row?.temporaryTasks ? [...row.temporaryTasks] : [],
      })
    },
    inMemoryPool,
    collectQuotes: async () => {
      await opts.onCollectQuotes?.()

      return opts.quotes
    },
    verifiedQuotes: async (_owner, _prefs, refs) => {
      await opts.onVerifiedQuotes?.()
      const found: Quote[] = []

      for (const ref of refs) {
        const hit = opts.quotes.find(
          (q) => q.pointer.id.equals(ref.id) && q.pointer.hash === ref.hash,
        )

        if (!hit) return
        found.push(hit)
      }

      return found
    },
    revise: (_viewer, change) => {
      reviseCalls.push(change)
      opts.onRevise?.(change)

      return Promise.resolve()
    },
  }

  return {
    controls: createReviewControls(deps),
    deps: deps as ReviewDeps,
    get poolTxCount() {
      return poolTxCount
    },
    inMemoryPool,
    memoriesCol,
    settingsCol,
    queueCol,
    reviseCalls,
    setMember: (value: boolean) => {
      isMember = value
    },
  }
}

describe('scan() transaction fencing (MEP-908)', () => {
  test('does not write a proposal and clears stale pending items when memory revision changes during scan', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const staleProposal: Proposal = {
      _id: 'old-pending',
      ...owner,
      memoryId: row._id.toHexString(),
      revision: 0,
      kind: 'stale',
      refs: [quotes[0]!.pointer],
      state: 'pending',
      createdAt: t(-5_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [staleProposal],
      onCollectQuotes: () => {
        h.memoriesCol.docs[0] = {
          ...h.memoriesCol.docs[0]!,
          revision: 1,
          origin: 'human',
          text: 'Idioma: francês',
          updatedAt: t(-500),
        }
      },
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toEqual([])
  })

  test('does not write a proposal and clears pending items when memory is marked wrong during scan', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const existingPending: Proposal = {
      _id: 'pending-for-wrong',
      ...owner,
      memoryId: row._id.toHexString(),
      revision: 0,
      kind: 'conflict',
      refs: [quotes[0]!.pointer, quotes[1]!.pointer],
      state: 'pending',
      createdAt: t(-5_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [existingPending],
      onCollectQuotes: () => {
        h.memoriesCol.docs[0] = { ...h.memoriesCol.docs[0]!, feedback: 'wrong' }
      },
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toEqual([])
  })

  test('does not write a proposal and clears pending items when memory is disabled or forgotten during scan', async () => {
    for (const tombstone of [{ disabledAt: t(-200) }, { forgottenAt: t(-200) }]) {
      const row = makeRecord()
      const quotes = [
        makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
        makeQuote('Idioma: português', 'sess-1', t(-1_000)),
      ]
      const existingPending: Proposal = {
        _id: 'pending-tombstone',
        ...owner,
        memoryId: row._id.toHexString(),
        revision: 0,
        kind: 'conflict',
        refs: [quotes[0]!.pointer, quotes[1]!.pointer],
        state: 'pending',
        createdAt: t(-5_000),
      }
      const h = buildHarness({
        memories: [row],
        quotes,
        proposals: [existingPending],
        onCollectQuotes: () => {
          h.memoriesCol.docs[0] = { ...h.memoriesCol.docs[0]!, ...tombstone }
        },
      })

      await h.controls.scan(owner)
      expect(h.queueCol.docs).toEqual([])
    }
  })

  test('pool barrier serializes concurrent personal DELETE with an in-flight scan transaction', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    let reachedScanWrite!: () => void
    const scanAtWrite = new Promise<void>((resolve) => {
      reachedScanWrite = resolve
    })
    let releaseScanWrite!: () => void
    const allowScanWrite = new Promise<void>((resolve) => {
      releaseScanWrite = resolve
    })
    const h = buildHarness({
      memories: [row],
      quotes,
      onQueueUpdate: async () => {
        reachedScanWrite()
        await allowScanWrite
      },
    })

    const scanPromise = h.controls.scan(owner)

    await scanAtWrite
    // Personal DELETE enters the same inMemoryPool while scan() holds the pool lock.
    let deleteStartedInsideTx = false
    const deletePromise = h.inMemoryPool({ ...owner, scope: 'personal' }, async () => {
      deleteStartedInsideTx = true
      await h.memoriesCol.updateOne(
        { _id: row._id, scope: 'personal' },
        { $inc: { revision: 1 }, $set: { disabledAt: now, disabledBy: owner.userId } },
      )
      await h.queueCol.deleteMany({
        userId: owner.userId,
        teamId: owner.teamId,
        state: { $ne: 'dismissed' },
        $or: [{ memoryId: row._id.toHexString() }, { otherId: row._id.toHexString() }],
      })
    })

    // Barrier holds personal DELETE until scan() commits, preventing write skew.
    await Promise.resolve()
    expect(deleteStartedInsideTx).toBe(false)
    releaseScanWrite()
    await Promise.all([scanPromise, deletePromise])
    expect(deleteStartedInsideTx).toBe(true)
    expect(h.memoriesCol.docs[0]?.disabledAt).toEqual(now)
    expect(h.queueCol.docs).toEqual([])
  })

  test('does not write a duplicate proposal if the newer counterpart becomes wrong during scan', async () => {
    const olderId = new ObjectId('650000000000000000000001')
    const newerId = new ObjectId('650000000000000000000002')
    const older = makeRecord({ _id: olderId, text: 'Prefer short titles' })
    const newer = makeRecord({
      _id: newerId,
      text: 'Prefer short titles.',
      conversationId: 'sess-2',
    })
    const quotes = [
      makeQuote('Prefer short titles', 'sess-1', t(-10_000)),
      makeQuote('Prefer short titles.', 'sess-2', t(-5_000)),
    ]
    const h = buildHarness({
      memories: [older, newer],
      quotes,
      onCollectQuotes: () => {
        const idx = h.memoriesCol.docs.findIndex((d) => d._id.equals(newerId))

        h.memoriesCol.docs[idx] = { ...h.memoriesCol.docs[idx]!, feedback: 'wrong' }
      },
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toEqual([])
  })

  test('aborts scan without writing proposals when account is paused or disabled during read', async () => {
    for (const patch of [
      { paused: true, revision: 2 },
      { reviewEnabled: false, revision: 2 },
      { ignoredSources: ['sess-1'], revision: 2 },
    ]) {
      const row = makeRecord()
      const quotes = [
        makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
        makeQuote('Idioma: português', 'sess-1', t(-1_000)),
      ]
      const h = buildHarness({
        memories: [row],
        quotes,
        onCollectQuotes: () => {
          h.settingsCol.docs[0] = { ...h.settingsCol.docs[0]!, ...patch }
        },
      })

      await h.controls.scan(owner)
      expect(h.queueCol.docs).toEqual([])
      expect(h.settingsCol.docs[0]?.reviewSeq).toBe(1)
    }
  })

  test('aborts scan when concurrent decide() dismisses a proposal during read', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const draft = propose(row, [row], quotes, now)!
    const id = proposalId(owner, draft)
    const pending: Proposal = {
      _id: id,
      ...owner,
      ...draft,
      state: 'pending',
      createdAt: t(-5_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [pending],
      onCollectQuotes: async () => {
        // Real concurrent decide() runs during scan() read phase.
        expect(await h.controls.decide(owner, id, 0, 'dismiss')).toBe('dismissed')
      },
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toHaveLength(1)
    expect(h.queueCol.docs[0]?.state).toBe('dismissed')
    expect(h.settingsCol.docs[0]?.reviewSeq).toBe(2)
  })

  test('aborts scan without writing proposals or advancing reviewSeq when membership is revoked', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const h = buildHarness({
      memories: [row],
      quotes,
      onCollectQuotes: () => {
        h.setMember(false)
      },
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toEqual([])
    expect(h.settingsCol.docs[0]?.reviewSeq).toBe(1)
  })

  test('never reopens a dismissed proposal with the same evidence on a subsequent scan', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const draft = propose(row, [row], quotes, now)!
    const id = proposalId(owner, draft)
    const dismissed: Proposal = {
      _id: id,
      ...owner,
      ...draft,
      state: 'dismissed',
      createdAt: t(-5_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [dismissed],
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toHaveLength(1)
    expect(h.queueCol.docs[0]?.state).toBe('dismissed')
  })

  test('removes a coexisting pending proposal for the same _id when a legacy dismissal matches kind and refs', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const draft = propose(row, [row], quotes, now)!
    const id = proposalId(owner, draft)
    const legacyDismissed: Proposal = {
      _id: 'legacy-dismissed-id',
      ...owner,
      ...draft,
      state: 'dismissed',
      createdAt: t(-6_000),
    }
    const duplicatePending: Proposal = {
      _id: id,
      ...owner,
      ...draft,
      state: 'pending',
      createdAt: t(-5_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [legacyDismissed, duplicatePending],
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toHaveLength(1)
    expect(h.queueCol.docs[0]?._id).toBe('legacy-dismissed-id')
    expect(h.queueCol.docs[0]?.state).toBe('dismissed')
  })

  test('clears obsolete pending proposals on a human-corrected memory with only pre-edit quotes', async () => {
    const editedAt = t(-5_000)
    const row = makeRecord({
      text: 'Run tests before deploy',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
    })
    const quotes = [
      makeQuote('Run tests before deploy', 'sess-1', t(-10_000)),
      makeQuote('Run tests before deploy', 'sess-2', t(-6_000)),
    ]
    const stalePending: Proposal = {
      _id: 'obsolete-human-pending',
      ...owner,
      memoryId: row._id.toHexString(),
      revision: 1,
      kind: 'recurring',
      refs: [quotes[0]!.pointer, quotes[1]!.pointer],
      state: 'pending',
      createdAt: t(-4_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [stalePending],
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toEqual([])
  })
})

describe('similar pair contract, not queued yet (MEP-1514)', () => {
  const one = { memoryId: 'a'.repeat(24), revision: 1 }
  const two = { memoryId: 'b'.repeat(24), revision: 4 }
  const session = {} as ClientSession

  test('the key ignores the order of the pair and follows both revisions', () => {
    const id = proposalId(owner, similarDraft(one, two))

    expect(similarDraft(two, one)).toEqual({
      ...one,
      kind: 'similar',
      otherId: two.memoryId,
      otherRevision: 4,
      refs: [one, two],
    })
    expect(proposalId(owner, similarDraft(two, one))).toBe(id)
    expect(proposalId(owner, similarDraft({ ...one, revision: 2 }, two))).not.toBe(id)
    expect(proposalId(owner, similarDraft(one, { ...two, revision: 5 }))).not.toBe(id)
  })

  test('a dismissed pair stays closed after a scan until either memory gets a new revision', async () => {
    const [left, right] = [makeRecord(), makeRecord({ text: 'Prefer short titles' })]
    const pair = [left, right].map((row) => ({ memoryId: row._id.toHexString(), revision: 0 }))
    const [first, second] = pair as [typeof one, typeof two]
    const draft = similarDraft(first, second)
    const dismissed = {
      _id: proposalId(owner, draft),
      ...owner,
      ...draft,
      state: 'dismissed',
      createdAt: t(-5_000),
    } as unknown as Proposal
    const h = buildHarness({ memories: [left, right], quotes: [], proposals: [dismissed] })
    const closed = (x: typeof one, y: typeof two, viewer = owner) =>
      wasClosed({ deps: h.deps, owner: viewer, session }, similarDraft(x, y))

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toEqual([dismissed])
    expect(await closed(first, second)).toBe(true)
    expect(await closed(second, first)).toBe(true)
    expect(await closed({ ...first, revision: 1 }, second)).toBe(false)
    expect(await closed(first, { ...second, revision: 1 })).toBe(false)
    expect(await closed(first, second, { ...owner, teamId: 'team-2' })).toBe(false)
  })
})

describe('decide(), list() and reviewDue() fencing (MEP-908)', () => {
  test('decide() rolls back queue state and rejects with 409 if account is paused mid-transaction', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const draft = propose(row, [row], quotes, now)!
    const id = proposalId(owner, draft)
    const pending: Proposal = {
      _id: id,
      ...owner,
      ...draft,
      state: 'pending',
      createdAt: t(-5_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [pending],
      onVerifiedQuotes: () => {
        h.settingsCol.docs[0] = {
          ...h.settingsCol.docs[0]!,
          paused: true,
          revision: 2,
        }
      },
    })

    await expect(h.controls.decide(owner, id, 0, 'accept')).rejects.toBeInstanceOf(AppError)
    expect(h.reviseCalls).toEqual([])
    // Transaction rollback reverts ONLY decide()'s queue write while preserving the concurrent pause.
    expect(h.queueCol.docs[0]?.state).toBe('pending')
    expect(h.settingsCol.docs[0]?.paused).toBe(true)
    expect(h.settingsCol.docs[0]?.revision).toBe(2)
  })

  test('decide() bumps reviewSeq and nextReview when dismissing a proposal', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const draft = propose(row, [row], quotes, now)!
    const id = proposalId(owner, draft)
    const pending: Proposal = {
      _id: id,
      ...owner,
      ...draft,
      state: 'pending',
      createdAt: t(-5_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [pending],
    })

    expect(await h.controls.decide(owner, id, 0, 'dismiss')).toBe('dismissed')
    expect(h.queueCol.docs[0]?.state).toBe('dismissed')
    expect(h.settingsCol.docs[0]?.reviewSeq).toBe(2)
    expect(h.settingsCol.docs[0]?.nextReview?.getTime()).toBe(now.getTime() + 3_600_000)
  })

  test('list/reviews fences pruning on preferences revision and never deletes a newly valid proposal', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const draft = propose(row, [row], quotes, now)!
    const id = proposalId(owner, draft)
    const freshPending: Proposal = {
      _id: id,
      ...owner,
      ...draft,
      state: 'pending',
      createdAt: t(-100),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      setting: makeSetting({ revision: 1, ignoredSources: ['sess-1'] }),
      proposals: [freshPending],
      onQueueFind: () => {
        // After list() read stale prefs (sess-1 ignored), owner un-ignored sess-1.
        h.settingsCol.docs[0] = {
          ...h.settingsCol.docs[0]!,
          revision: 2,
          ignoredSources: [],
          reviewSeq: 2,
        }
      },
    })

    expect(await h.controls.reviews(owner)).toEqual([])
    // Read-only listing must preserve the newly valid pending proposal.
    expect(h.queueCol.docs).toHaveLength(1)
    expect(h.queueCol.docs[0]?._id).toBe(id)
    expect(h.queueCol.docs[0]?.state).toBe('pending')
  })

  test('list/reviews prunes orphaned proposals from newly ignored sources while surfacing older valid ones', async () => {
    const validRow = makeRecord({
      _id: new ObjectId('650000000000000000000001'),
      conversationId: 'sess-valid',
      text: 'Idioma: inglês',
      createdAt: t(-20_000),
      updatedAt: t(-20_000),
    })
    const validQuotes = [
      makeQuote('Idioma: inglês', 'sess-valid', t(-20_000)),
      makeQuote('Idioma: português', 'sess-valid', t(-15_000)),
    ]
    const validDraft = propose(validRow, [validRow], validQuotes, now)

    expect(validDraft).toBeDefined()
    const validId = proposalId(owner, validDraft!)
    const olderValidProposal: Proposal = {
      _id: validId,
      ...owner,
      ...validDraft!,
      state: 'pending',
      createdAt: t(-10_000),
    }
    const ignoredRows: AgentMemoryRecord[] = []
    const ignoredQuotes: Quote[] = []
    const ignoredProposals: Proposal[] = []

    for (let i = 0; i < 16; i++) {
      const ignoredRow = makeRecord({
        conversationId: 'sess-ignored',
        text: `Tema ${String(i)}: claro`,
      })
      const q1 = makeQuote(`Tema ${String(i)}: claro`, 'sess-ignored', t(-9_000 + i * 10))
      const q2 = makeQuote(`Tema ${String(i)}: escuro`, 'sess-ignored', t(-8_000 + i * 10))
      const ignoredDraft = propose(ignoredRow, [ignoredRow], [q1, q2], now)!

      ignoredRows.push(ignoredRow)
      ignoredQuotes.push(q1, q2)
      ignoredProposals.push({
        _id: proposalId(owner, ignoredDraft),
        ...owner,
        ...ignoredDraft,
        state: 'pending',
        // Tie timestamps on half the batch to exercise the (createdAt, _id) keyset tiebreaker.
        createdAt: t(-5_000 + Math.floor(i / 2) * 100),
      })
    }
    const h = buildHarness({
      memories: [validRow, ...ignoredRows],
      quotes: [...validQuotes, ...ignoredQuotes],
      setting: makeSetting({ revision: 2, ignoredSources: ['sess-ignored'] }),
      proposals: [olderValidProposal, ...ignoredProposals],
    })
    const items = await h.controls.reviews(owner)

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id: validId,
      kind: 'conflict',
      memoryId: validRow._id.toHexString(),
      suggestedText: 'Idioma: português',
    })
    // Fenced pruning cleared all 16 orphaned ignored-source proposals and kept the valid one.
    expect(h.queueCol.docs.map((d) => d._id)).toEqual([validId])
  })

  test('list/reviews caps pagination to 4 pages per call and drains orphans incrementally', async () => {
    const validRow = makeRecord({
      _id: new ObjectId('650000000000000000000001'),
      conversationId: 'sess-valid',
      text: 'Idioma: inglês',
      createdAt: t(-100_000),
      updatedAt: t(-100_000),
    })
    const validQuotes = [
      makeQuote('Idioma: inglês', 'sess-valid', t(-100_000)),
      makeQuote('Idioma: português', 'sess-valid', t(-90_000)),
    ]
    const validDraft = propose(validRow, [validRow], validQuotes, now)!
    const validId = proposalId(owner, validDraft)
    const olderValidProposal: Proposal = {
      _id: validId,
      ...owner,
      ...validDraft,
      state: 'pending',
      createdAt: t(-80_000),
    }
    const ignoredProposals: Proposal[] = Array.from({ length: 64 }, (_, i) => ({
      _id: `ignored-${String(i).padStart(2, '0')}`,
      ...owner,
      memoryId: new ObjectId().toHexString(),
      revision: 0,
      kind: 'stale',
      refs: [validQuotes[0]!.pointer],
      state: 'pending',
      createdAt: t(-70_000 + i * 100),
    }))
    let findCalls = 0
    const h = buildHarness({
      memories: [validRow],
      quotes: validQuotes,
      setting: makeSetting({ revision: 2, ignoredSources: ['sess-ignored'] }),
      proposals: [olderValidProposal, ...ignoredProposals],
      onQueueFind: () => {
        findCalls++
      },
    })

    // First call stops at 4 pages (64 rows), batching pruning into 1 transaction per page.
    expect(await h.controls.reviews(owner)).toEqual([])
    expect(findCalls).toBe(4)
    expect(h.poolTxCount).toBe(5)
    expect(h.settingsCol.docs[0]?.pruneSeq).toBe(4)
    expect(h.queueCol.docs.map((d) => d._id)).toEqual([validId])

    // Subsequent call immediately surfaces the valid proposal on page 1.
    const next = await h.controls.reviews(owner)

    expect(next).toHaveLength(1)
    expect(next[0]?.id).toBe(validId)
  })

  test('prunePendingBatch locks settings on revision so a concurrent source re-enable cannot be deleted', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const draft = propose(row, [row], quotes, now)!
    const id = proposalId(owner, draft)
    const pending: Proposal = {
      _id: id,
      ...owner,
      ...draft,
      state: 'pending',
      createdAt: t(-100),
    }
    let settingsUpdates = 0
    const h = buildHarness({
      memories: [row],
      quotes,
      setting: makeSetting({ revision: 1, ignoredSources: ['sess-1'] }),
      proposals: [pending],
      onSettingsUpdate: () => {
        settingsUpdates++
        // Call 1 is scan()'s claim; call 2 is prunePendingBatch()'s conditional lock write.
        // Simulate updatePreferences() re-allowing sess-1 right before the prune lock executes.
        if (settingsUpdates === 2) {
          h.settingsCol.docs[0] = {
            ...h.settingsCol.docs[0]!,
            revision: 2,
            ignoredSources: [],
            reviewSeq: 3,
          }
        }
      },
    })

    expect(await h.controls.reviews(owner)).toEqual([])
    expect(settingsUpdates).toBe(2)
    expect(h.settingsCol.docs[0]?.pruneSeq).toBeUndefined()
    // Re-allowed pending proposal survives and surfaces on the next reviews() call.
    expect(h.queueCol.docs).toHaveLength(1)
    expect(h.queueCol.docs[0]?._id).toBe(id)
    const surfaced = await h.controls.reviews(owner)

    expect(surfaced).toHaveLength(1)
    expect(surfaced[0]?.id).toBe(id)
  })

  test('candidates() paginates past >64 ignored-source candidates without starving older valid candidates', async () => {
    const validRow = makeRecord({
      _id: new ObjectId('650000000000000000000001'),
      conversationId: 'sess-valid',
      text: 'Run tests before deploy',
      createdAt: t(-120_000),
      updatedAt: t(-120_000),
    })
    const validQuotes = [
      makeQuote('Run tests before deploy', 'sess-valid', t(-120_000)),
      makeQuote('Run tests before deploy', 'sess-valid-2', t(-110_000)),
    ]
    const validDraft = propose(validRow, [validRow], validQuotes, now)

    expect(validDraft?.kind).toBe('recurring')
    const validId = proposalId(owner, validDraft!)
    const olderValidCandidate: Proposal = {
      _id: validId,
      ...owner,
      ...validDraft!,
      state: 'candidate',
      createdAt: t(-100_000),
    }
    const ignoredCandidates: Proposal[] = Array.from({ length: 70 }, (_, i) => ({
      _id: `ignored-cand-${String(i).padStart(2, '0')}`,
      ...owner,
      memoryId: new ObjectId().toHexString(),
      revision: 0,
      kind: 'recurring',
      refs: [validQuotes[0]!.pointer, validQuotes[1]!.pointer],
      state: 'candidate',
      createdAt: t(-70_000 + i * 100),
    }))
    let findCalls = 0
    const h = buildHarness({
      memories: [validRow],
      quotes: validQuotes,
      setting: makeSetting({ revision: 2, ignoredSources: ['sess-ignored'] }),
      proposals: [olderValidCandidate, ...ignoredCandidates],
      onQueueFind: () => {
        findCalls++
      },
    })

    const candidates = await h.controls.candidates(owner)

    expect(findCalls).toBe(5)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]).toMatchObject({
      memoryId: validRow._id.toHexString(),
      text: 'Run tests before deploy',
      revision: 0,
    })
    // Candidate state is never pruned; all 71 records stay intact without opening write transactions.
    expect(h.queueCol.docs).toHaveLength(71)
    expect(h.poolTxCount).toBe(0)
  })

  test('prunePending fences deleteOne on revision so a concurrently updated pending proposal is not deleted', async () => {
    const row = makeRecord({ _id: new ObjectId('650000000000000000000009'), revision: 0 })
    const quotes = [makeQuote('Idioma: inglês', 'sess-1', t(-10_000))]
    const stalePending: Proposal = {
      _id: 'shared-proposal-id',
      ...owner,
      memoryId: row._id.toHexString(),
      revision: 0,
      kind: 'stale',
      refs: [quotes[0]!.pointer],
      state: 'pending',
      createdAt: t(-5_000),
    }
    let mutated = false
    const h = buildHarness({
      memories: [row],
      quotes,
      // Cursor already passed row._id so scan() skips row on this pass and list() runs prunePending.
      setting: makeSetting({ cursor: new ObjectId('650000000000000000000001') }),
      proposals: [stalePending],
      onVerifiedQuotes: () => {
        if (mutated) return
        mutated = true
        // Concurrently, the proposal document is replaced at revision 1 before deleteOne runs.
        h.queueCol.docs[0] = { ...h.queueCol.docs[0]!, revision: 1 }
      },
    })

    await h.controls.reviews(owner)
    // deleteOne matched revision 0 only, so the newer revision 1 proposal survives.
    expect(h.queueCol.docs).toHaveLength(1)
    expect(h.queueCol.docs[0]?.revision).toBe(1)
  })

  test('reviews() purges a legacy pending proposal for a memory marked wrong via fenced scan', async () => {
    const row = makeRecord({ feedback: 'wrong' })
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const legacyPending: Proposal = {
      _id: 'legacy-wrong-proposal',
      ...owner,
      memoryId: row._id.toHexString(),
      revision: 0,
      kind: 'conflict',
      refs: [quotes[0]!.pointer, quotes[1]!.pointer],
      state: 'pending',
      createdAt: t(-5_000),
    }
    const h = buildHarness({
      memories: [row],
      quotes,
      proposals: [legacyPending],
    })

    expect(await h.controls.reviews(owner)).toEqual([])
    expect(h.queueCol.docs).toEqual([])
  })

  test('reviewDue() binds its reservation token to scan() and aborts if settings change in between', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const h = buildHarness({
      memories: [row],
      quotes,
      setting: makeSetting({ revision: 1, reviewSeq: 1, nextReview: t(-1_000) }),
    })

    // Window race: between reviewDue() claiming reviewSeq=2 and scan() starting,
    // preferences changed (revision=2, reviewSeq=3).
    await reviewDue({
      now: () => now,
      settings: () => h.settingsCol as unknown as ReturnType<ReviewDeps['settings']>,
      controls: () => ({
        scan: async (target, expected) => {
          expect(expected).toEqual({ revision: 1, reviewSeq: 2 })
          h.settingsCol.docs[0] = {
            ...h.settingsCol.docs[0]!,
            revision: 2,
            reviewSeq: 3,
          }
          await h.controls.scan(target, expected)
        },
      }),
    })
    expect(h.queueCol.docs).toEqual([])

    // Clean pass: no concurrent change between reservation and scan -> writes proposal.
    h.settingsCol.docs[0] = {
      ...h.settingsCol.docs[0]!,
      nextReview: t(-1_000),
    }
    await reviewDue({
      now: () => now,
      settings: () => h.settingsCol as unknown as ReturnType<ReviewDeps['settings']>,
      controls: () => h.controls,
    })
    expect(h.queueCol.docs).toHaveLength(1)
    expect(h.queueCol.docs[0]?.kind).toBe('conflict')
  })
})
