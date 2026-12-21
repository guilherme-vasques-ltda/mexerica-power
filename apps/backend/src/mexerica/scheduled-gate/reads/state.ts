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
  /** Who agreed and when: state saved under another consent is never read back. */
  consentStamp?: string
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

export type GateOwnerRef = { source: GateSource; sourceId: string; userId: string; teamId: string }

export type GateStateStore = {
  load: (key: string) => Promise<GateReadsStateDoc | null>
  /** A run that read cleanly: new step state, last result, streak cleared. */
  saveClean: (
    owner: GateOwnerRef,
    configHash: string,
    consentStamp: string,
    steps: ReadsGateStateRecord,
    result: GateLastResult,
    now: Date,
  ) => Promise<void>
  /** An errored run: counts it and returns the streak after it. */
  recordError: (
    owner: GateOwnerRef,
    result: GateLastResult,
    now: Date,
  ) => Promise<{ streak: number; notified: boolean }>
  /** After a pause: restarts the count, keeping the mark that the owner was told. */
  markPaused: (key: string, now: Date) => Promise<void>
  /** First claim wins; only the winner tells the owner. */
  claimNotice: (key: string, now: Date) => Promise<boolean>
  discard: (key: string) => Promise<void>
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
export const consentStampOf = (gate: Pick<ReadsGate, 'ownerConsent'>): string =>
  `${gate.ownerConsent?.approvedBy ?? ''}:${String(new Date(gate.ownerConsent?.approvedAt ?? 0).getTime())}`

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

export const mongoGateStateStore: GateStateStore = {
  load: (key) => gateStateCollection().findOne({ _id: key }),
  async saveClean(owner, configHash, consentStamp, steps, result, now) {
    await gateStateCollection().updateOne(
      { _id: gateStateKey(owner.source, owner.sourceId) },
      {
        $set: {
          source: owner.source,
          sourceId: owner.sourceId,
          userId: owner.userId,
          teamId: owner.teamId,
          configHash,
          consentStamp,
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
  },
  async recordError(owner, result, now) {
    const row = await gateStateCollection().findOneAndUpdate(
      { _id: gateStateKey(owner.source, owner.sourceId) },
      {
        $inc: { errorStreak: 1 },
        $set: {
          source: owner.source,
          sourceId: owner.sourceId,
          userId: owner.userId,
          teamId: owner.teamId,
          lastResult: result,
          updatedAt: now,
          expireAt: expiry(now),
        },
        $setOnInsert: { configHash: '', steps: {} },
      },
      { upsert: true, returnDocument: 'after' },
    )

    return { streak: row?.errorStreak ?? 1, notified: Boolean(row?.notifiedAt) }
  },
  async markPaused(key, now) {
    await gateStateCollection().updateOne(
      { _id: key },
      { $set: { errorStreak: 0, pausedAt: now, updatedAt: now } },
    )
  },
  async claimNotice(key, now) {
    const claimed = await gateStateCollection().updateOne(
      { _id: key, notifiedAt: { $exists: false } },
      { $set: { notifiedAt: now } },
    )

    return claimed.modifiedCount === 1
  },
  async discard(key) {
    await gateStateCollection().deleteOne({ _id: key })
  },
}

/** Drops what a gate remembered: its steps, last result and error count. */
export const discardReadsGateState = (
  source: GateSource,
  sourceId: string,
  store: GateStateStore = mongoGateStateStore,
) => store.discard(gateStateKey(source, sourceId))
