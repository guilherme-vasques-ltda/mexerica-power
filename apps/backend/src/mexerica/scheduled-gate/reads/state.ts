// Mexerica (MEP-1574, slice 7): what a reads gate remembers between runs, one small row per gate.
// Keys are fixed (`s0`..`s3`), each value is capped, and the whole row stays under a byte limit.
// The row is dropped when consent is revoked or the Trigger is removed, and expires on its own.
import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import {
  READS_MAX_STEPS,
  READS_STATE_FIELD_MAX_LENGTH,
  READS_STATE_MAX_BYTES,
  READS_STATE_TTL_MS,
} from './types'

import type { ReadsGate, ReadsGateStateRecord, ReadsReason } from './types'

export type GateSource = 'trigger'

export type GateLastResult = {
  at: Date
  decision: 'pass' | 'skip'
  reason: ReadsReason
  errored?: boolean
}

export type GateReadsStateDoc = {
  _id: string
  source: GateSource
  sourceId: string
  userId: string
  teamId: string
  configHash: string
  /** When the owner agreed (ms): state of another consent is never read back or written over. */
  consentAt?: number
  /** Set when the consent was taken back: nothing is written to this row until it is cleared. */
  revoked?: true
  steps: ReadsGateStateRecord
  /** Errors in a row; reset by a run that read cleanly and when the gate pauses its owner's work. */
  errorStreak: number
  /** Set once the owner was told about a pause; cleared by the next clean run. */
  notifiedAt?: Date
  pausedAt?: Date
  lastResult?: GateLastResult
  updatedAt: Date
  expireAt: Date
}

export type GateRowOwner = { userId: string; teamId: string }

export type GateOwnerRef = {
  source: GateSource
  sourceId: string
  userId: string
  teamId: string
  /** The consent this run belongs to; every write is bound to it. */
  consentAt: number
}

export type GateStateStore = {
  load: (key: string) => Promise<GateReadsStateDoc | null>
  /**
   * A run that read cleanly: new step state, last result, streak cleared. False when the row belongs
   * to a newer consent or the consent was taken back: nothing is written then, and nothing is created.
   */
  saveClean: (
    owner: GateOwnerRef,
    configHash: string,
    steps: ReadsGateStateRecord,
    result: GateLastResult,
    now: Date,
  ) => Promise<boolean>
  /** An errored run: counts it and returns the streak after it (0 when the write was refused). */
  recordError: (
    owner: GateOwnerRef,
    result: GateLastResult,
    now: Date,
  ) => Promise<{ streak: number; notified: boolean }>
  /** After a pause: restarts the count, keeping the mark that the owner was told. */
  markPaused: (key: string, now: Date, consentAt: number) => Promise<void>
  /** First claim wins; only the winner tells the owner. */
  claimNotice: (key: string, now: Date, consentAt: number) => Promise<boolean>
  /**
   * The consent was taken back: the row is emptied and closed to writes until it is discarded.
   * A run passes the consent it started with and cannot close the row of a newer one.
   */
  revoke: (key: string, now: Date, consentAt?: number, owner?: GateRowOwner) => Promise<void>
  /**
   * The gate was saved with a new consent: an empty row of that consent replaces what was there, so a
   * run that started under an older one can neither count, write nor recreate anything.
   */
  floor: (key: string, now: Date, consentAt: number, owner?: GateRowOwner) => Promise<void>
  /** Likewise: a run passes its consent and cannot drop the row of a newer one. */
  discard: (key: string, consentAt?: number) => Promise<void>
}

export const gateStateKey = (source: GateSource, sourceId: string) => `${source}:${sourceId}`

export const gateStateCollection = () =>
  db().collection<GateReadsStateDoc>('mexerica_gate_reads_state')

export async function setupGateReadsStateIndexes(): Promise<void> {
  await gateStateCollection().createIndex(
    { expireAt: 1 },
    { name: 'gate_reads_expire', expireAfterSeconds: 0 },
  )
  await gateStateCollection().createIndex({ teamId: 1 }, { name: 'gate_reads_team' })
  await gateStateCollection().createIndex({ userId: 1 }, { name: 'gate_reads_user' })
}

/** Same steps and combine rule, same hash: a changed gate starts again from a new baseline. */
export function readsConfigHash(gate: Pick<ReadsGate, 'steps' | 'combine'>): string {
  return createHash('sha256')
    .update(JSON.stringify({ steps: gate.steps, combine: gate.combine ?? 'any' }))
    .digest('hex')
    .slice(0, 32)
}

/** The consent a gate was saved with; a gate saved again has a new one, so old state is dropped. */
export const consentAtOf = (gate: Pick<ReadsGate, 'ownerConsent'>): number =>
  new Date(gate.ownerConsent?.approvedAt ?? 0).getTime()

/** What a delivery carries to prove which consent the check that woke the Bot was run under. */
export const consentStampOf = (gate: Pick<ReadsGate, 'ownerConsent'>): string =>
  `${gate.ownerConsent?.approvedBy ?? ''}:${String(consentAtOf(gate))}`

export const stepKey = (index: number) => `s${String(index)}`

/** Keys, value length and total size are bounded, so a row can never grow from what was read. */
export function checkStateSize(steps: ReadsGateStateRecord): boolean {
  const entries = Object.entries(steps)

  if (entries.length > READS_MAX_STEPS) return false
  for (const [key, value] of entries) {
    if (!/^s[0-3]$/u.test(key)) return false
    for (const field of [value.cursor, value.value])
      if (field !== undefined && field.length > READS_STATE_FIELD_MAX_LENGTH) return false
  }

  return Buffer.byteLength(JSON.stringify(steps), 'utf8') <= READS_STATE_MAX_BYTES
}

const expiry = (now: Date) => new Date(now.getTime() + READS_STATE_TTL_MS)

/** A write is allowed only on a row of the same or an older consent that was not taken back. */
const writableAt = (key: string, consentAt: number) => ({
  _id: key,
  revoked: { $ne: true as const },
  consentAt: { $not: { $gt: consentAt } },
})
const writable = (owner: GateOwnerRef) =>
  writableAt(gateStateKey(owner.source, owner.sourceId), owner.consentAt)

const refused = (error: unknown) => (error as { code?: number } | null)?.code === 11000

export const mongoGateStateStore: GateStateStore = {
  load: (key) => gateStateCollection().findOne({ _id: key }),
  async saveClean(owner, configHash, steps, result, now) {
    try {
      await gateStateCollection().updateOne(
        writable(owner),
        {
          $set: {
            source: owner.source,
            sourceId: owner.sourceId,
            userId: owner.userId,
            teamId: owner.teamId,
            configHash,
            consentAt: owner.consentAt,
            steps,
            errorStreak: 0,
            lastResult: result,
            updatedAt: now,
            expireAt: expiry(now),
          },
          $unset: { notifiedAt: '', pausedAt: '' },
        },
        { upsert: true },
      )

      return true
    } catch (error) {
      if (refused(error)) return false
      throw error
    }
  },
  async recordError(owner, result, now) {
    try {
      const row = await gateStateCollection().findOneAndUpdate(
        writable(owner),
        {
          $inc: { errorStreak: 1 },
          $set: {
            source: owner.source,
            sourceId: owner.sourceId,
            userId: owner.userId,
            teamId: owner.teamId,
            consentAt: owner.consentAt,
            lastResult: result,
            updatedAt: now,
            expireAt: expiry(now),
          },
          $setOnInsert: { configHash: '', steps: {} },
        },
        { upsert: true, returnDocument: 'after' },
      )

      return { streak: row?.errorStreak ?? 1, notified: Boolean(row?.notifiedAt) }
    } catch (error) {
      if (refused(error)) return { streak: 0, notified: false }
      throw error
    }
  },
  async markPaused(key, now, consentAt) {
    await gateStateCollection().updateOne(writableAt(key, consentAt), {
      $set: { errorStreak: 0, pausedAt: now, updatedAt: now },
    })
  },
  async claimNotice(key, now, consentAt) {
    const claimed = await gateStateCollection().updateOne(
      { ...writableAt(key, consentAt), notifiedAt: { $exists: false } },
      { $set: { notifiedAt: now } },
    )

    return claimed.modifiedCount === 1
  },
  async floor(key, now, consentAt, owner) {
    await gateStateCollection().replaceOne(
      { _id: key },
      {
        _id: key,
        ...owner,
        consentAt,
        configHash: '',
        steps: {},
        errorStreak: 0,
        updatedAt: now,
        expireAt: expiry(now),
      } as GateReadsStateDoc,
      { upsert: true },
    )
  },
  async revoke(key, now, consentAt, owner) {
    try {
      await gateStateCollection().replaceOne(
        consentAt === undefined
          ? { _id: key }
          : { _id: key, consentAt: { $not: { $gt: consentAt } } },
        {
          _id: key,
          ...owner,
          revoked: true,
          consentAt: Number.MAX_SAFE_INTEGER,
          configHash: '',
          steps: {},
          errorStreak: 0,
          updatedAt: now,
          expireAt: expiry(now),
        } as GateReadsStateDoc,
        { upsert: true },
      )
    } catch (error) {
      if (!refused(error)) throw error
    }
  },
  async discard(key, consentAt) {
    await gateStateCollection().deleteOne(
      consentAt === undefined
        ? { _id: key }
        : { _id: key, consentAt: { $not: { $gt: consentAt } } },
    )
  },
}

/** Drops what a gate remembered: its steps, last result and error count. */
export const discardReadsGateState = (
  source: GateSource,
  sourceId: string,
  store: GateStateStore = mongoGateStateStore,
) => store.discard(gateStateKey(source, sourceId))

/** The owner took the consent back: what the gate remembered is emptied and closed to writes. */
export const revokeReadsGateState = (
  source: GateSource,
  sourceId: string,
  owner?: GateRowOwner,
  store: GateStateStore = mongoGateStateStore,
) => store.revoke(gateStateKey(source, sourceId), new Date(), undefined, owner)

/** A gate saved with a new consent starts from an empty row of that consent. */
export const floorReadsGateState = (
  source: GateSource,
  sourceId: string,
  consentAt: number,
  owner?: GateRowOwner,
  store: GateStateStore = mongoGateStateStore,
) => store.floor(gateStateKey(source, sourceId), new Date(), consentAt, owner)
