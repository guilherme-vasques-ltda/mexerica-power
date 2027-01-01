// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { memoryOn } from '@/mexerica/context-policy'
import { readPrepared } from '@/mexerica/request-reads/reads'

import { nextNight } from './dreaming'
import { allows } from './review-policy'

import type { ReviewRestrictions } from './review-policy'
import type { ClientSession, ObjectId } from 'mongodb'

import type { MemoryChoice } from './model-config'

export { allows } from './review-policy'

export type Owner = { userId: string; teamId: string }
export type Preferences = ReviewRestrictions & {
  revision: number
  reviewEnabled: boolean
  captureEnabled?: boolean
  dreamingEnabled?: boolean
  dreamingTimeZone?: string
  memoryModel?: MemoryChoice
  lastDreamingReview?: {
    day: string
    reviewedAt: Date
    reviewed: number
    statements: number
    suggestions: number
  }
}
export type Setting = Owner &
  Preferences & {
    _id: string
    captureKeys?: string[]
    nextDream?: Date
    dreamCursor?: ObjectId
    cursor?: ObjectId
    nextReview?: Date
    reviewedAt?: Date
    writeSeq?: number
    reviewSeq?: number
    pruneSeq?: number
  }
type Toggle = { id: string; enabled: boolean }
export type PreferencePatch = Partial<
  Pick<
    Preferences,
    'paused' | 'reviewEnabled' | 'captureEnabled' | 'dreamingEnabled' | 'dreamingTimeZone'
  >
> & {
  memoryModel?: MemoryChoice | 'auto'
  revision: number
  ignoreSource?: Toggle
  temporaryTask?: Toggle
}
export const settings = () => db().collection<Setting>('mexerica_memory_controls')
export const digest = (...parts: unknown[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const key = ({ userId, teamId }: Owner) => digest(userId, teamId)

export async function preferences(
  owner: Owner,
  session?: ClientSession,
  personalOnly = false,
): Promise<Preferences> {
  const _id = key(owner)
  const read = () => settings().findOne({ _id }, { session, maxTimeMS: 500 })
  const row = await (session ? read() : readPrepared(`memory-settings:${_id}`, read))

  return {
    revision: row?.revision ?? 0,
    paused: Boolean(row?.paused) || (!personalOnly && !(await memoryOn(owner.teamId, session))),
    reviewEnabled: row?.reviewEnabled ?? false,
    captureEnabled: row?.captureEnabled === true,
    dreamingEnabled: row?.dreamingEnabled === true,
    dreamingTimeZone: row?.dreamingTimeZone ?? 'UTC',
    lastDreamingReview: row?.lastDreamingReview,
    ...(row?.memoryModel === undefined ? {} : { memoryModel: row.memoryModel }),
    ignoredSources: row?.ignoredSources ?? [],
    temporaryTasks: row?.temporaryTasks ?? [],
  }
}

/** Force a write conflict with a concurrent pause or task exclusion. A
 * transaction retry must read the new choice before inserting any memory. */
export async function lockedPreferences(
  owner: Owner,
  sessionId: string,
  session: ClientSession,
): Promise<Preferences | undefined> {
  const { userId, teamId } = owner

  if (!userId || !teamId) return
  const p = await preferences(owner, session)

  if (!allows(p, sessionId)) return
  await settings().updateOne(
    { _id: key(owner) },
    { $setOnInsert: { userId, teamId, ...p }, $inc: { writeSeq: 1 } },
    { session, upsert: true },
  )

  return p
}

export async function lockMemoryPreferences(
  owner: Owner,
  sessionId: string,
  session: ClientSession,
): Promise<boolean> {
  return Boolean(await lockedPreferences(owner, sessionId, session))
}

export async function memoryAllowed(
  userId: string,
  teamId: string,
  sessionId: string,
): Promise<boolean> {
  if (!userId || !teamId || !sessionId) return false
  try {
    return allows(await preferences({ userId, teamId }), sessionId)
  } catch {
    return false
  }
}

async function toggle(owner: Owner, list: string[], change?: Toggle) {
  if (!change) return list
  const unique = new Set(list)

  if (change.enabled) {
    const { privateReviewTask } = await import('./tasks')

    if (!(await privateReviewTask(owner, change.id)))
      throw new AppError(404, 'not_found', 'Private task not found')
    unique.add(change.id)
    if (unique.size > 100) throw new AppError(400, 'invalid_request', 'Too many excluded tasks')
  } else unique.delete(change.id)

  return [...unique]
}

export function stale(): never {
  throw new AppError(409, 'conflict', 'The memory or preferences changed. Reload and retry.')
}
function memoryModelPatch({ memoryModel }: PreferencePatch, before: Preferences) {
  if (memoryModel === 'auto') return {}
  const model = memoryModel === undefined ? before.memoryModel : memoryModel

  return model === undefined ? {} : { memoryModel: model }
}

export async function updatePreferences(owner: Owner, input: PreferencePatch) {
  const before = await preferences(owner, undefined, true)

  if (before.revision !== input.revision) stale()
  const after: Preferences = {
    revision: before.revision + 1,
    paused: input.paused ?? before.paused,
    reviewEnabled: input.reviewEnabled ?? before.reviewEnabled,
    captureEnabled: input.captureEnabled ?? before.captureEnabled,
    dreamingEnabled: input.dreamingEnabled ?? before.dreamingEnabled,
    dreamingTimeZone: input.dreamingTimeZone ?? before.dreamingTimeZone,
    ...memoryModelPatch(input, before),
    ignoredSources: await toggle(owner, before.ignoredSources, input.ignoreSource),
    temporaryTasks: await toggle(owner, before.temporaryTasks, input.temporaryTask),
  }

  const reschedule =
    after.dreamingEnabled &&
    (!before.dreamingEnabled || before.paused || after.dreamingTimeZone !== before.dreamingTimeZone)
  const schedule = reschedule
    ? { nextDream: nextNight(new Date(), after.dreamingTimeZone ?? 'UTC') }
    : {}

  try {
    const row = await settings().findOneAndUpdate(
      { _id: key(owner), revision: input.revision },
      {
        $set: { ...owner, ...after, ...schedule, nextReview: new Date() },
        $unset: { cursor: '', ...(input.memoryModel === 'auto' && { memoryModel: '' }) },
        $inc: { reviewSeq: 1 },
      },
      { upsert: input.revision === 0, returnDocument: 'after' },
    )

    if (!row) stale()
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) stale()
    throw error
  }

  return { ...after, lastDreamingReview: before.lastDreamingReview }
}
