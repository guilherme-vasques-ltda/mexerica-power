// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { propose } from './proposals-review'

import type { AgentMemoryRecord } from '../types'
import type { Quote } from '@/mexerica/memory-control/evidence'

const now = new Date('2026-10-01T12:00:00.000Z')
const t = (offsetMs: number) => new Date(now.getTime() + offsetMs)

function makeRecord(overrides: Partial<AgentMemoryRecord> = {}): AgentMemoryRecord {
  return {
    _id: new ObjectId(),
    scope: 'personal',
    ownerUserId: 'user-1',
    teamId: 'team-1',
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

describe('propose() — wrong feedback and tombstones (MEP-908)', () => {
  test('never proposes conflict, correction, stale, duplicate, or recurring for feedback === wrong', () => {
    const olderId = new ObjectId('650000000000000000000001')
    const newerId = new ObjectId('650000000000000000000002')
    const wrongRow = makeRecord({
      _id: olderId,
      text: 'Idioma: inglês',
      feedback: 'wrong',
      validUntil: t(-1_000),
      updatedAt: t(-200 * 86_400_000),
    })
    const duplicateTarget = makeRecord({
      _id: newerId,
      text: 'Idioma: inglês.',
      conversationId: 'sess-2',
    })
    const quotes: Quote[] = [
      makeQuote('Idioma: inglês', 'sess-1', t(-200 * 86_400_000)),
      makeQuote('Idioma: inglês.', 'sess-2', t(-5_000)),
      makeQuote('Idioma: inglês', 'sess-3', t(-4_000)),
      makeQuote('Idioma: português', 'sess-1', t(-3_000)),
      makeQuote('Idioma: português', 'sess-1', t(-2_000)),
    ]

    expect(propose(wrongRow, [wrongRow, duplicateTarget], quotes, now)).toBeUndefined()
    // Even without a duplicate candidate, conflict/correction, stale, and recurring stay blocked.
    expect(propose(wrongRow, [wrongRow], quotes, now)).toBeUndefined()
    expect(propose(wrongRow, [wrongRow], [quotes[0]!], now)).toBeUndefined()
    expect(propose(wrongRow, [wrongRow], [quotes[0]!, quotes[2]!], now)).toBeUndefined()
  })

  test('never proposes for disabled or forgotten records', () => {
    const baseQuotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]
    const disabled = makeRecord({ disabledAt: t(-500) })
    const forgotten = makeRecord({ forgottenAt: t(-500) })

    expect(propose(disabled, [disabled], baseQuotes, now)).toBeUndefined()
    expect(propose(forgotten, [forgotten], baseQuotes, now)).toBeUndefined()
  })

  test('ignores wrong, disabled, forgotten, or expired candidates for duplicate proposals', () => {
    const olderId = new ObjectId('650000000000000000000001')
    const newerId = new ObjectId('650000000000000000000002')
    const row = makeRecord({ _id: olderId, text: 'Prefer short titles' })
    const quotes = [
      makeQuote('Prefer short titles', 'sess-1', t(-10_000)),
      makeQuote('Prefer short titles.', 'sess-2', t(-5_000)),
    ]

    for (const badPatch of [
      { feedback: 'wrong' as const },
      { disabledAt: t(-1_000) },
      { forgottenAt: t(-1_000) },
      { validUntil: t(-1_000) },
    ]) {
      const other = makeRecord({
        _id: newerId,
        text: 'Prefer short titles.',
        conversationId: 'sess-2',
        ...badPatch,
      })

      expect(propose(row, [row, other], quotes, now)).toBeUndefined()
    }
  })
})

describe('propose() — human-corrected memories (MEP-908)', () => {
  test('does not propose conflict or correction from quotes at or before the human correction', () => {
    const editedAt = t(-5_000)
    const row = makeRecord({
      text: 'Idioma: português',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
    })
    const quotes = [
      makeQuote('Idioma: português', 'sess-1', t(-10_000)),
      makeQuote('Idioma: inglês', 'sess-1', t(-6_000)),
      makeQuote('Idioma: inglês', 'sess-1', editedAt),
    ]

    expect(propose(row, [row], quotes, now)).toBeUndefined()
  })

  test('confirming a human correction covers the quotes up to the confirmation', () => {
    const row = makeRecord({
      text: 'Idioma: português',
      origin: 'human',
      revision: 2,
      updatedAt: t(-9_000),
      lastVerifiedAt: t(-5_000),
    })
    const quotes = [
      makeQuote('Idioma: português', 'sess-1', t(-10_000)),
      makeQuote('Idioma: inglês', 'sess-1', t(-6_000)),
    ]

    expect(propose(row, [row], quotes, now)).toBeUndefined()
    expect(propose({ ...row, lastVerifiedAt: undefined }, [row], quotes, now)).toBeDefined()
  })

  test('does not propose duplicate from citations at or before the human correction', () => {
    const editedAt = t(-5_000)
    const olderId = new ObjectId('650000000000000000000001')
    const newerId = new ObjectId('650000000000000000000002')
    const row = makeRecord({
      _id: olderId,
      text: 'Prefer short titles',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
    })
    const other = makeRecord({
      _id: newerId,
      text: 'Prefer short titles.',
      conversationId: 'sess-2',
      updatedAt: t(-7_000),
    })
    const quotes = [
      makeQuote('Prefer short titles', 'sess-1', t(-10_000)),
      makeQuote('Prefer short titles.', 'sess-2', editedAt),
    ]

    expect(propose(row, [row, other], quotes, now)).toBeUndefined()
  })

  test('does not propose stale or recurring from citations at or before the human correction', () => {
    const editedAt = t(-5_000)
    const row = makeRecord({
      text: 'Run tests before deploy',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
      validUntil: t(-1_000),
    })
    const quotes = [
      makeQuote('Run tests before deploy', 'sess-1', t(-10_000)),
      makeQuote('Run tests before deploy', 'sess-2', editedAt),
    ]

    expect(propose(row, [row], quotes, now)).toBeUndefined()
  })

  test('does not propose anything when owner wrote custom text not backed by a quote', () => {
    const row = makeRecord({
      text: 'Idioma: francês',
      origin: 'human',
      revision: 1,
      updatedAt: t(-5_000),
      validUntil: t(-1_000),
    })
    const quotes = [
      makeQuote('Idioma: inglês', 'sess-1', t(-10_000)),
      makeQuote('Idioma: português', 'sess-1', t(-1_000)),
    ]

    expect(propose(row, [row], quotes, now)).toBeUndefined()
  })

  test('still allows proposals when genuinely new owner citations arrive after the human edit', () => {
    const editedAt = t(-5_000)
    const row = makeRecord({
      text: 'Idioma: português',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
    })
    const conflictQuotes = [
      makeQuote('Idioma: português', 'sess-1', t(-10_000)),
      makeQuote('Idioma: espanhol', 'sess-1', t(-1_000)),
    ]
    const conflict = propose(row, [row], conflictQuotes, now)

    expect(conflict).toMatchObject({ kind: 'conflict', memoryId: row._id.toHexString() })

    const recurringRow = makeRecord({
      text: 'Run tests before deploy',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
    })
    const recurringQuotes = [
      makeQuote('Run tests before deploy', 'sess-1', t(-10_000)),
      makeQuote('Run tests before deploy', 'sess-2', t(-1_000)),
    ]
    const recurring = propose(recurringRow, [recurringRow], recurringQuotes, now)

    expect(recurring).toMatchObject({ kind: 'recurring', memoryId: recurringRow._id.toHexString() })
  })

  test('does not propose duplicate when counterpart was human-edited at or after its citation', () => {
    const olderId = new ObjectId('650000000000000000000001')
    const newerId = new ObjectId('650000000000000000000002')
    const editedAt = t(-5_000)
    const row = makeRecord({ _id: olderId, text: 'Prefer short titles', updatedAt: t(-10_000) })
    const humanOther = makeRecord({
      _id: newerId,
      text: 'Prefer short titles.',
      conversationId: 'sess-2',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
    })
    const preEditQuotes = [
      makeQuote('Prefer short titles', 'sess-1', t(-10_000)),
      makeQuote('Prefer short titles.', 'sess-2', editedAt),
    ]

    expect(propose(row, [row, humanOther], preEditQuotes, now)).toBeUndefined()

    const postEditQuote = makeQuote('Prefer short titles.', 'sess-2', t(-1_000))
    const dup = propose(row, [row, humanOther], [...preEditQuotes, postEditQuote], now)

    expect(dup).toMatchObject({
      kind: 'duplicate',
      memoryId: olderId.toHexString(),
      otherId: newerId.toHexString(),
      refs: [preEditQuotes[0]!.pointer, postEditQuote.pointer],
    })
  })

  test('does not let an earlier pre-edit quote mask a later eligible stale or recurring citation', () => {
    const editedAt = t(-5_000)
    const staleRow = makeRecord({
      text: 'Run tests before deploy',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
      validUntil: t(-1_000),
    })
    const earlySame = makeQuote('Run tests before deploy', 'sess-1', t(-10_000))
    const lateSame = makeQuote('Run tests before deploy', 'sess-1', t(-2_000))
    const staleDraft = propose(staleRow, [staleRow], [earlySame, lateSame], now)

    expect(staleDraft).toMatchObject({
      kind: 'stale',
      memoryId: staleRow._id.toHexString(),
      refs: [lateSame.pointer],
    })
    // Re-verifying with only the cited quote reproduces the exact same draft.
    expect(propose(staleRow, [staleRow], [lateSame], now)).toEqual(staleDraft)

    const recurringRow = makeRecord({
      text: 'Run tests before deploy',
      origin: 'human',
      revision: 1,
      updatedAt: editedAt,
    })
    const earlyOther = makeQuote('Run tests before deploy', 'sess-2', t(-8_000))
    const lateOther = makeQuote('Run tests before deploy', 'sess-2', t(-1_000))
    const recurringDraft = propose(
      recurringRow,
      [recurringRow],
      [earlySame, earlyOther, lateOther],
      now,
    )

    expect(recurringDraft).toMatchObject({
      kind: 'recurring',
      refs: [earlySame.pointer, lateOther.pointer],
    })
  })
})

describe('propose() — baseline behavior for saved memories', () => {
  test('picks latest conflicting quote even if input quotes are unsorted', () => {
    const row = makeRecord({ text: 'Idioma: inglês', updatedAt: t(-10_000) })
    const qOrig = makeQuote('Idioma: inglês', 'sess-1', t(-10_000))
    const qMid = makeQuote('Idioma: francês', 'sess-1', t(-4_000))
    const qLatest = makeQuote('Idioma: português', 'sess-1', t(-1_000))
    const draft = propose(row, [row], [qLatest, qOrig, qMid], now)

    expect(draft).toMatchObject({
      kind: 'conflict',
      refs: [qOrig.pointer, qLatest.pointer],
    })
  })
})
