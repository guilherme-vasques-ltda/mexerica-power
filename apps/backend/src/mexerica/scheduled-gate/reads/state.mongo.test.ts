// The state of a reads gate against a real MongoDB: one small row per gate, counted errors, one notice,
// and gone when consent is revoked, the Loop ends or the account or team is erased. Runs when
// TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { endLoop } from '@/mexerica/loops/checks'
import { loops } from '@/mexerica/loops/store'
import { GATE_READS_TEAM_DATA } from '@/mexerica/team-data/gate-reads-data'

import {
  discardReadsGateState,
  gateStateCollection,
  gateStateKey,
  mongoGateStateStore as store,
  setupGateReadsStateIndexes,
} from './state'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const sourceId = new ObjectId().toHexString()
const ref = { source: 'trigger' as const, sourceId, userId, teamId }
const key = gateStateKey('trigger', sourceId)
const now = new Date('2026-12-21T10:00:00.000Z')
const result = { at: now, decision: 'skip' as const, reason: 'read_failed' as const, errored: true }

describe.skipIf(!process.env.TEST_MONGODB_URI)('reads gate state', () => {
  beforeAll(async () => {
    await connectDb()
    await setupGateReadsStateIndexes()
  })
  afterAll(async () => {
    await gateStateCollection().deleteMany({ teamId })
    await closeDb()
  })
  beforeEach(async () => {
    await gateStateCollection().deleteMany({ teamId })
  })

  test('a clean run keeps the steps and last result and clears any earlier error count', async () => {
    await store.recordError(ref, result, now)
    await store.saveClean(
      ref,
      'hash',
      { s0: { cursor: now.toISOString() } },
      { at: now, decision: 'pass', reason: 'condition_met' },
      now,
    )
    const row = await store.load(key)

    expect(row).toMatchObject({
      errorStreak: 0,
      configHash: 'hash',
      steps: { s0: { cursor: now.toISOString() } },
    })
    expect(row?.lastResult?.decision).toBe('pass')
    expect(row?.expireAt.getTime()).toBeGreaterThan(now.getTime())
  })

  test('errors are counted in a row, and only the first claim of the notice wins', async () => {
    expect((await store.recordError(ref, result, now)).streak).toBe(1)
    expect((await store.recordError(ref, result, now)).streak).toBe(2)
    expect((await store.recordError(ref, result, now)).streak).toBe(3)
    expect(await store.claimNotice(key, now)).toBe(true)
    expect(await store.claimNotice(key, now)).toBe(false)
    await store.markPaused(key, now)
    expect(await store.load(key)).toMatchObject({ errorStreak: 0, pausedAt: now })
    expect((await store.recordError(ref, result, now)).notified).toBe(true)
  })

  test('discarding drops the row, and an ended Loop with a reads gate drops its own', async () => {
    await store.saveClean(ref, 'h', {}, { at: now, decision: 'skip', reason: 'no_change' }, now)
    await discardReadsGateState('trigger', sourceId)
    expect(await store.load(key)).toBeNull()

    const loopId = new ObjectId()
    const loopRef = { ...ref, source: 'loop' as const, sourceId: loopId.toHexString() }

    await loops().insertOne({
      _id: loopId,
      userId,
      teamId,
      sessionId: 'chat',
      requestedBy: userId,
      reason: 'r',
      check: 'c',
      status: 'active',
      maxChecks: 3,
      checks: 0,
      scheduledGate: {
        kind: 'reads',
        steps: [{ op: 'notes_changed' }],
        ownerConsent: { approvedBy: userId, approvedAt: now },
      },
      deadlineAt: now,
      wakes: [],
      tokens: 0,
      createdAt: now,
      updatedAt: now,
    })
    await store.saveClean(loopRef, 'h', {}, { at: now, decision: 'skip', reason: 'no_change' }, now)
    await endLoop({ _id: loopId }, 'cancelled', 'removed', now)
    expect(await store.load(gateStateKey('loop', loopRef.sourceId))).toBeNull()
    await loops().deleteOne({ _id: loopId })
  })

  test('team deletion and account erasure remove the rows', async () => {
    const [entry] = GATE_READS_TEAM_DATA

    await store.saveClean(ref, 'h', {}, { at: now, decision: 'skip', reason: 'no_change' }, now)
    await entry!.eraseTeam?.(teamId)
    expect(await store.load(key)).toBeNull()
    await store.saveClean(ref, 'h', {}, { at: now, decision: 'skip', reason: 'no_change' }, now)
    await entry!.eraseAccount?.(userId)
    expect(await store.load(key)).toBeNull()
  })
})
