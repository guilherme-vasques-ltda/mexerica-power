// The state of a reads gate against a real MongoDB: one small row per gate, counted errors, one notice,
// and gone when consent is revoked, the Trigger is removed or the account or team is erased. Runs when
// TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { GATE_READS_TEAM_DATA } from '@/mexerica/team-data/gate-reads-data'

import {
  discardReadsGateState,
  floorReadsGateState,
  revokeReadsGateState,
  gateStateCollection,
  gateStateKey,
  mongoGateStateStore as store,
  setupGateReadsStateIndexes,
} from './state'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const sourceId = new ObjectId().toHexString()
const ref = { source: 'trigger' as const, sourceId, userId, teamId, consentAt: 1000 }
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
      consentAt: 1000,
      steps: { s0: { cursor: now.toISOString() } },
    })
    expect(row?.lastResult?.decision).toBe('pass')
    expect(row?.expireAt.getTime()).toBeGreaterThan(now.getTime())
  })

  test('errors are counted in a row, and only the first claim of the notice wins', async () => {
    expect((await store.recordError(ref, result, now)).streak).toBe(1)
    expect((await store.recordError(ref, result, now)).streak).toBe(2)
    expect((await store.recordError(ref, result, now)).streak).toBe(3)
    expect(await store.claimNotice(key, now, 1000)).toBe(true)
    expect(await store.claimNotice(key, now, 1000)).toBe(false)
    await store.markPaused(key, now, 1000)
    expect(await store.load(key)).toMatchObject({ errorStreak: 0, pausedAt: now })
    expect((await store.recordError(ref, result, now)).notified).toBe(true)
  })

  test('after a revocation nothing is written or counted again, and a newer consent starts over', async () => {
    const clean = { at: now, decision: 'skip' as const, reason: 'no_change' as const }

    await store.saveClean(ref, 'h', { s0: { value: 'old' } }, clean, now)
    await store.revoke(key, now)
    expect(await store.load(key)).toMatchObject({ revoked: true, steps: {}, errorStreak: 0 })
    expect(await store.saveClean(ref, 'h', { s0: { value: 'back' } }, clean, now)).toBe(false)
    expect(await store.recordError(ref, result, now)).toEqual({ streak: 0, notified: false })
    expect(await store.recordError({ ...ref, consentAt: 5000 }, result, now)).toEqual({
      streak: 0,
      notified: false,
    })
    expect(await store.load(key)).toMatchObject({ revoked: true, steps: {}, errorStreak: 0 })
    await discardReadsGateState('trigger', sourceId)
    expect(await store.saveClean({ ...ref, consentAt: 2000 }, 'h', {}, clean, now)).toBe(true)
    expect(await store.saveClean(ref, 'h', {}, clean, now)).toBe(false)
    expect(await store.recordError(ref, result, now)).toEqual({ streak: 0, notified: false })
    expect(await store.load(key)).toMatchObject({ consentAt: 2000, errorStreak: 0 })
    expect((await store.load(key))?.revoked).toBeUndefined()
  })

  test('a run of an older consent cannot pause, notify, close or drop the row of a newer one', async () => {
    const clean = { at: now, decision: 'skip' as const, reason: 'no_change' as const }
    const newer = { ...ref, consentAt: 3000 }

    await store.saveClean(newer, 'h', { s0: { value: 'new' } }, clean, now)
    await store.recordError(newer, result, now)
    await store.markPaused(key, now, 1000)
    expect(await store.claimNotice(key, now, 1000)).toBe(false)
    await store.revoke(key, now, 1000)
    await store.discard(key, 1000)
    expect(await store.load(key)).toMatchObject({
      consentAt: 3000,
      errorStreak: 1,
      steps: { s0: { value: 'new' } },
    })
    expect((await store.load(key))?.revoked).toBeUndefined()
    expect((await store.load(key))?.pausedAt).toBeUndefined()
    expect(await store.claimNotice(key, now, 3000)).toBe(true)
    await store.discard(key, 3000)
    expect(await store.load(key)).toBeNull()
  })

  test('a run that closes a row after a revocation, or after a removal, creates nothing of its own', async () => {
    await store.revoke(key, now, 1000)
    expect(await store.load(key)).toMatchObject({ revoked: true, steps: {} })
    await store.markPaused(key, now, 1000)
    expect(await store.claimNotice(key, now, 1000)).toBe(false)
    await discardReadsGateState('trigger', sourceId)
    await store.markPaused(key, now, 1000)
    await store.discard(key, 1000)
    expect(await store.load(key)).toBeNull()
  })

  test('a gate saved with a new consent, or taken away, leaves nothing for an older run to recreate', async () => {
    const clean = { at: now, decision: 'skip' as const, reason: 'no_change' as const }
    const owner = { userId, teamId }

    await store.saveClean(ref, 'h', { s0: { value: 'old' } }, clean, now)
    await store.floor(key, now, 4000, owner)
    expect(await store.load(key)).toMatchObject({
      consentAt: 4000,
      steps: {},
      errorStreak: 0,
      userId,
      teamId,
    })
    expect(await store.saveClean(ref, 'h', { s0: { value: 'stale' } }, clean, now)).toBe(false)
    expect(await store.recordError(ref, result, now)).toEqual({ streak: 0, notified: false })
    expect(await store.recordError({ ...ref, consentAt: 3999 }, result, now)).toEqual({
      streak: 0,
      notified: false,
    })
    expect(await store.load(key)).toMatchObject({ consentAt: 4000, steps: {}, errorStreak: 0 })
    expect((await store.recordError({ ...ref, consentAt: 4000 }, result, now)).streak).toBe(1)
    await revokeReadsGateState('trigger', sourceId, owner)
    expect(await store.recordError({ ...ref, consentAt: 4000 }, result, now)).toEqual({
      streak: 0,
      notified: false,
    })
    expect(await store.saveClean({ ...ref, consentAt: 9000 }, 'h', {}, clean, now)).toBe(false)
    await floorReadsGateState('trigger', sourceId, 9000, owner)
    expect(await store.saveClean({ ...ref, consentAt: 9000 }, 'h', {}, clean, now)).toBe(true)
  })

  test('discarding drops the row', async () => {
    await store.saveClean(ref, 'h', {}, { at: now, decision: 'skip', reason: 'no_change' }, now)
    await discardReadsGateState('trigger', sourceId)
    expect(await store.load(key)).toBeNull()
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
