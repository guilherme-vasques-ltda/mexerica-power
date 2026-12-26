// Where the Director keeps its settings, its memory of what it already looked at, its last
// summary and its lessons (one document per person and team), and its log of every wake.
import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import { normalizeAutopilotScope } from './autopilot-settings-policy'
import { MINUTE } from './brief-policy'
import { DEFAULT_DIRECTOR_SETTINGS } from './director-policy'

import type { LessonConfidence } from './director-lessons-policy'
import type { DirectorSettings } from './director-policy'
import type { Scope } from './proposal-store'

export const DIRECTOR_VERDICTS = ['unblocked', 'needs_you', 'finished', 'skipped'] as const
export type DirectorVerdict = (typeof DIRECTOR_VERDICTS)[number]
export type DirectorOutcome = 'nothing_new' | 'summarized' | 'proposed' | 'skipped' | 'failed'
export type DirectorSkipReason =
  'quiet_hours' | 'focus' | 'daily_limit' | 'usage_limit' | 'no_model' | 'error'

export type DirectorLine = {
  sessionId: string
  title: string
  verdict: DirectorVerdict
  /** A short reason code the app words: stalled, failed, decision, finished, proposal, rule. */
  reason: string
}

export type DirectorSummary = { id: string; at: Date; lines: DirectorLine[]; notice: boolean }

export type DirectorLesson = {
  id: string
  scope: 'task' | 'project' | 'general'
  sessionId?: string
  projectId?: string
  preference?: { habit?: string; key: string; value: string; source: string; messageId: string }
  words: string
  meaning: string
  evidence?: string
  confidence?: LessonConfidence
  confounded?: boolean
  createdAt: Date
  updatedAt: Date
  via: 'window' | 'chat'
}

export type SeenEntry = {
  sessionId: string
  at: Date
  reason?: string
  questionId?: string
  askedAt?: number
}
export type DeferredCheck = { sessionId: string; at: Date; attempts: number; retryAt: Date }

export type DirectorDoc = Scope & {
  settings: DirectorSettings
  revision: number
  nextWakeAt?: Date
  wakeLeaseId?: string
  lastWakeAt?: Date
  lastOutcome?: DirectorOutcome
  lastSkipReason?: DirectorSkipReason
  day?: string
  wakesToday?: number
  modelWakesToday?: number
  noticesToday?: number
  wakeCount?: number
  seen?: SeenEntry[]
  deferred?: DeferredCheck[]
  summary?: DirectorSummary
  lessons?: DirectorLesson[]
  learnSince?: Date
  enrolledAt: Date
  updatedAt: Date
}

export type DirectorLogDoc = Scope & {
  _id: string
  at: Date
  kind: 'wake' | 'settings' | 'lesson' | 'reset'
  via: 'window' | 'chat' | 'schedule'
  outcome?: DirectorOutcome
  looked: number
  items: DirectorLine[]
  resumedId?: string
  note?: string
  classificationCalls?: number
  decisionChecks?: number
  /** Estimated classifier input only. */
  tokens?: number
  expiresAt: Date
}

export const LOG_KEEP_DAYS = 30
export const WAKE_LEASE_MS = 15 * MINUTE

export const directors = () => db().collection<DirectorDoc>('mexerica_berga_director')
export const directorLog = () => db().collection<DirectorLogDoc>('mexerica_berga_director_log')

let indexes: Promise<unknown> | undefined

export function setupDirector(): Promise<unknown> {
  indexes ??= Promise.all([
    directors().createIndex({ teamId: 1, userId: 1 }, { unique: true }),
    directors().createIndex({ 'settings.mode': 1, nextWakeAt: 1 }),
    directorLog().createIndex({ teamId: 1, userId: 1, at: -1 }),
    directorLog().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const key = (scope: Scope) => {
  const { teamId, userId } = normalizeAutopilotScope(scope)

  return { teamId, userId }
}

export const readDirector = (scope: Scope) => directors().findOne(key(scope))

/**
 * The Director comes on by default: the first read of the brief, the control tower or the
 * Director itself enrolls the person with the defaults and a first wake one interval later.
 */
export async function ensureDirector(
  scope: Scope,
  now: Date,
  locale?: string,
): Promise<DirectorDoc> {
  const settings = { ...DEFAULT_DIRECTOR_SETTINGS, ...(locale ? { locale } : {}) }
  const found = await directors().findOneAndUpdate(
    key(scope),
    {
      $setOnInsert: {
        ...key(scope),
        settings,
        revision: 0,
        nextWakeAt: new Date(now.getTime() + settings.intervalMinutes * MINUTE),
        enrolledAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!found) throw new Error('Director document missing after upsert')

  return found
}

export async function claimDueDirector(
  now: Date,
): Promise<{ doc: DirectorDoc; leaseId: string } | null> {
  const leaseId = randomUUID()
  const doc = await directors().findOneAndUpdate(
    { 'settings.mode': { $ne: 'off' }, nextWakeAt: { $lte: now } },
    { $set: { nextWakeAt: new Date(now.getTime() + WAKE_LEASE_MS), wakeLeaseId: leaseId } },
    { sort: { nextWakeAt: 1 }, returnDocument: 'after' },
  )

  return doc ? { doc, leaseId } : null
}

/** A manual wake takes the same lease, so it never runs beside a scheduled one. */
export async function claimDirectorNow(
  scope: Scope,
  now: Date,
): Promise<{ doc: DirectorDoc; leaseId: string } | null> {
  const leaseId = randomUUID()
  const doc = await directors().findOneAndUpdate(
    {
      ...key(scope),
      $or: [{ wakeLeaseId: { $exists: false } }, { nextWakeAt: { $lte: now } }],
    },
    { $set: { nextWakeAt: new Date(now.getTime() + WAKE_LEASE_MS), wakeLeaseId: leaseId } },
    { returnDocument: 'after' },
  )

  return doc ? { doc, leaseId } : null
}

export type WakeResult = {
  now: Date
  day: string
  nextWakeAt: Date
  outcome?: DirectorOutcome
  skipReason?: DirectorSkipReason
  usedModel: boolean
  noticed: boolean
  counted: boolean
  seen?: SeenEntry[]
  deferred?: DeferredCheck[]
  summary?: DirectorSummary
}

const dayCount = (field: string, day: string, inc: boolean) => ({
  $cond: [
    { $eq: ['$day', day] },
    { $add: [{ $ifNull: [`$${field}`, 0] }, inc ? 1 : 0] },
    inc ? 1 : 0,
  ],
})

/** Ends a wake under its own lease: a stop or a newer wake in between is never overwritten. */
export async function finishDirectorWake(
  scope: Scope,
  leaseId: string,
  result: WakeResult,
): Promise<boolean> {
  const set: Record<string, unknown> = { nextWakeAt: result.nextWakeAt, updatedAt: result.now }

  if (result.outcome) {
    set.lastWakeAt = result.now
    set.lastOutcome = result.outcome
  }
  if (result.seen) set.seen = { $literal: result.seen }
  if (result.deferred) set.deferred = { $literal: result.deferred }
  if (result.summary) set.summary = { $literal: result.summary }
  const updated = await directors().updateOne({ ...key(scope), wakeLeaseId: leaseId }, [
    {
      $set: {
        wakesToday: dayCount('wakesToday', result.day, result.counted),
        modelWakesToday: dayCount('modelWakesToday', result.day, result.usedModel),
        noticesToday: dayCount('noticesToday', result.day, result.noticed),
        wakeCount: { $add: [{ $ifNull: ['$wakeCount', 0] }, result.counted ? 1 : 0] },
      },
    },
    { $set: { ...set, day: result.day, lastSkipReason: result.skipReason ?? '$$REMOVE' } },
    { $unset: ['wakeLeaseId'] },
  ])

  return updated.modifiedCount === 1
}

// A superseded turn must not restore old state, but inference still consumed a daily slot.
export async function countDiscardedModelWake(scope: Scope, day: string) {
  await directors().updateOne(
    { ...key(scope), $or: [{ day: { $exists: false } }, { day: { $lte: day } }] },
    [
      {
        $set: {
          day,
          wakesToday: dayCount('wakesToday', day, true),
          noticesToday: dayCount('noticesToday', day, false),
          modelWakesToday: dayCount('modelWakesToday', day, true),
        },
      },
    ],
  )
}

export async function appendDirectorLog(
  scope: Scope,
  entry: Omit<DirectorLogDoc, '_id' | 'teamId' | 'userId' | 'expiresAt'>,
): Promise<void> {
  await directorLog().insertOne({
    _id: randomUUID(),
    ...key(scope),
    ...entry,
    expiresAt: new Date(entry.at.getTime() + LOG_KEEP_DAYS * 24 * 60 * MINUTE),
  })
}

export const listDirectorLog = (scope: Scope, limit = 50) =>
  directorLog().find(key(scope)).sort({ at: -1 }).limit(limit).toArray()

export async function weekTokens(scope: Scope, now: Date): Promise<number> {
  const [row] = await directorLog()
    .aggregate<{ total: number }>([
      { $match: { ...key(scope), at: { $gte: new Date(now.getTime() - 7 * 24 * 60 * MINUTE) } } },
      { $group: { _id: null, total: { $sum: { $ifNull: ['$tokens', 0] } } } },
    ])
    .toArray()

  return row?.total ?? 0
}

export { key as directorKey }
