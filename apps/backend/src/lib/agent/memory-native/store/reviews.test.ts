// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'

import { proposalId, propose } from './proposals-review'
import { createReviewControls } from './reviews'

import type { Proposal } from './proposals-review'
import type { ReviewDeps } from './reviews'
import type { AgentMemoryRecord } from '../types'
import type { Quote } from '@/mexerica/memory-control/evidence'
import type { Owner, Preferences, Setting } from '@/mexerica/memory-control/settings'
import type { ClientSession } from 'mongodb'

const now = new Date('2026-10-01T12:00:00.000Z')
const t = (offsetMs: number) => new Date(now.getTime() + offsetMs)
const owner: Owner = { userId: 'user-1', teamId: 'team-1' }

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
    case '$type':
      return val !== 'string' || typeof actual === 'string'
    default:
      return true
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

  return 0
}

function makeFakeCollection<T extends Record<string, unknown>>(initial: T[] = []) {
  const docs: T[] = initial.map((d) => ({ ...d }))

  return {
    docs,
    findOne: (filter: Record<string, unknown>) => {
      const hit = docs.find((d) => matchesFilter(d, filter))

      return Promise.resolve(hit ? { ...hit } : null)
    },
    find: (filter: Record<string, unknown>) => {
      let matched = docs.filter((d) => matchesFilter(d, filter)).map((d) => ({ ...d }))

      const cursor = {
        sort: (spec: Record<string, 1 | -1>) => {
          const entry = Object.entries(spec)[0]

          if (entry) {
            const [field, dir] = entry

            matched = matched.sort((a, b) => {
              const cmp = compareValues(a[field], b[field])

              return dir === -1 ? -cmp : cmp
            })
          }

          return cursor
        },
        limit: (n: number) => {
          matched = matched.slice(0, n)

          return cursor
        },
        toArray: () => Promise.resolve(matched),
      }

      return cursor
    },
    updateOne: (
      filter: Record<string, unknown>,
      update: {
        $set?: Record<string, unknown>
        $unset?: Record<string, unknown>
        $inc?: Record<string, number>
        $setOnInsert?: Record<string, unknown>
      },
      opts?: { upsert?: boolean },
    ) => {
      const idx = docs.findIndex((d) => matchesFilter(d, filter))

      if (idx === -1) {
        if (!opts?.upsert) return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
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
        docs.push(inserted as T)

        return Promise.resolve({ matchedCount: 0, modifiedCount: 0, upsertedCount: 1 })
      }
      const unsetKeys = new Set(Object.keys(update.$unset ?? {}))
      const next: Record<string, unknown> = Object.fromEntries(
        Object.entries({ ...docs[idx], ...(update.$set ?? {}) }).filter(([k]) => !unsetKeys.has(k)),
      )

      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          next[k] = Number(next[k] ?? 0) + delta
        }
      }
      docs[idx] = next as T

      return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
    },
    deleteOne: (filter: Record<string, unknown>) => {
      const idx = docs.findIndex((d) => matchesFilter(d, filter))

      if (idx === -1) return Promise.resolve({ deletedCount: 0 })
      docs.splice(idx, 1)

      return Promise.resolve({ deletedCount: 1 })
    },
    deleteMany: (filter: Record<string, unknown>) => {
      let deleted = 0

      for (let i = docs.length - 1; i >= 0; i--) {
        if (matchesFilter(docs[i]!, filter)) {
          docs.splice(i, 1)
          deleted++
        }
      }

      return Promise.resolve({ deletedCount: deleted })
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
  onCollectQuotes?: () => void
  onVerifiedQuotes?: () => void
  onRevise?: (change: unknown) => void
}) {
  const memoriesCol = makeFakeCollection<AgentMemoryRecord>(opts.memories)
  const settingsCol = makeFakeCollection<Setting>([opts.setting ?? makeSetting()])
  const queueCol = makeFakeCollection<Proposal>(opts.proposals ?? [])
  let isMember = opts.member ?? true
  const reviseCalls: unknown[] = []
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
        ignoredSources: row?.ignoredSources ?? [],
        temporaryTasks: row?.temporaryTasks ?? [],
      })
    },
    inMemoryPool: async (_pool, operation) => operation({} as ClientSession),
    collectQuotes: () => {
      opts.onCollectQuotes?.()

      return Promise.resolve(opts.quotes)
    },
    verifiedQuotes: (_owner, _prefs, refs) => {
      opts.onVerifiedQuotes?.()
      const found: Quote[] = []

      for (const ref of refs) {
        const hit = opts.quotes.find(
          (q) => q.pointer.id.equals(ref.id) && q.pointer.hash === ref.hash,
        )

        if (!hit) return Promise.resolve(undefined)
        found.push(hit)
      }

      return Promise.resolve(found)
    },
    revise: (_viewer, change) => {
      reviseCalls.push(change)
      opts.onRevise?.(change)

      return Promise.resolve()
    },
  }

  return {
    controls: createReviewControls(deps),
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
        // Even if revision were not incremented, feedback === 'wrong' must block and purge.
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

  test('aborts scan when decide() or another scan bumps reviewSeq/nextReview during read', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const h = buildHarness({
      memories: [row],
      quotes,
      onCollectQuotes: () => {
        // Concurrent decide() or scheduler claim advances nextReview and reviewSeq
        // even though cursor stays unset and revision stays unchanged.
        h.settingsCol.docs[0] = {
          ...h.settingsCol.docs[0]!,
          nextReview: t(3_600_000),
          reviewSeq: 2,
        }
      },
    })

    await h.controls.scan(owner)
    expect(h.queueCol.docs).toEqual([])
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

  test('never reopens a dismissed proposal matching the same kind and evidence refs', async () => {
    const row = makeRecord()
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const draft = propose(row, [row], quotes, now)!
    const dismissed: Proposal = {
      _id: 'legacy-dismissed-id',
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

describe('decide() and reviews() fencing (MEP-908)', () => {
  test('decide() rejects with 409 conflict if account is paused before settings lock commits', async () => {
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

  test('reviews() purges a legacy pending proposal for a memory marked wrong', async () => {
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
})
