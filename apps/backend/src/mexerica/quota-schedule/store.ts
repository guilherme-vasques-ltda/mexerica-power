import { createHash, randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { QuotaBinding, QuotaWindowBasis } from './quota'

export const QUOTA_SCHEDULE_COLLECTION = 'mexerica_quota_schedules'
const HOUR = 60 * 60_000
const RETAIN_MS = 30 * 24 * HOUR
const LAUNCH_LEASE_MS = 2 * 60_000

export type Scope = { teamId: string; sessionId: string; actorUserId: string }
export type ScheduleStatus =
  'waiting' | 'starting' | 'dispatching' | 'sent' | 'cancelled' | 'failed' | 'uncertain'
export type DismissableQuotaStatus = Extract<ScheduleStatus, 'sent' | 'failed' | 'uncertain'>
export type Schedule = Scope & {
  _id: string
  messageId: string
  text?: string
  contentHash: string
  locale: string
  binding: QuotaBinding
  window: QuotaWindowBasis
  resetAt: Date
  checkAt: Date
  deadline: Date
  purgeAt: Date
  status: ScheduleStatus
  active?: true
  hidden?: true
  attempt?: string
}

export const quotaSchedules = () => db().collection<Schedule>(QUOTA_SCHEDULE_COLLECTION)

let indexed: Promise<unknown> | undefined

export function ensureQuotaScheduleIndexes() {
  indexed ??= Promise.all([
    quotaSchedules().createIndex(
      { teamId: 1, sessionId: 1, actorUserId: 1, active: 1 },
      {
        unique: true,
        partialFilterExpression: { active: true },
      },
    ),
    quotaSchedules().createIndex({ status: 1, checkAt: 1 }),
    quotaSchedules().createIndex({ sessionId: 1 }),
    quotaSchedules().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

export const quotaScheduleId = (scope: Scope, messageId: string) =>
  createHash('sha256')
    .update(JSON.stringify([scope.teamId, scope.sessionId, scope.actorUserId, messageId]))
    .digest('hex')

const quotaTextHash = (id: string, text: string) =>
  createHash('sha256')
    .update(JSON.stringify([id, text]))
    .digest('hex')

export function assertSameQuotaText(record: Schedule, text: string) {
  if (record.contentHash !== quotaTextHash(record._id, text))
    throw new AppError(
      409,
      'message_id_conflict',
      'This message ID was used for different content.',
    )
}

export async function addQuotaSchedule(
  scope: Scope,
  input: { messageId: string; text: string; locale: string },
  binding: QuotaBinding,
  resetAt: Date,
  window: QuotaWindowBasis,
) {
  await ensureQuotaScheduleIndexes()
  const _id = quotaScheduleId(scope, input.messageId)
  const schedule: Schedule = {
    ...scope,
    ...input,
    _id,
    contentHash: quotaTextHash(_id, input.text),
    binding,
    window,
    resetAt,
    checkAt: resetAt,
    deadline: new Date(resetAt.getTime() + 24 * HOUR),
    purgeAt: new Date(resetAt.getTime() + RETAIN_MS),
    status: 'waiting',
    active: true,
  }

  try {
    await quotaSchedules().insertOne(schedule)

    return schedule
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === 11000)) throw error
    const existing = await quotaSchedules().findOne({ _id: schedule._id })

    if (existing) {
      assertSameQuotaText(existing, input.text)

      return existing
    }
    throw new AppError(
      409,
      'quota_schedule_conflict',
      'A message already waits for the usage limit.',
    )
  }
}

export function scheduleView({ messageId, text, resetAt, status }: Schedule) {
  return { messageId, text, resetAt, status }
}

export async function cancelQuotaSchedule(scope: Scope, messageId: string) {
  const _id = quotaScheduleId(scope, messageId)
  const cancelled = await quotaSchedules().updateOne(
    { _id, status: { $in: ['waiting', 'starting'] } },
    { $set: { status: 'cancelled', hidden: true }, $unset: { active: '', text: '', attempt: '' } },
  )

  if (cancelled.modifiedCount) return true

  return Boolean(
    await quotaSchedules().findOne({ _id, status: 'cancelled' }, { projection: { _id: 1 } }),
  )
}

export async function dismissQuotaSchedule(
  scope: Scope,
  messageId: string,
  status: DismissableQuotaStatus,
) {
  const dismissed = await quotaSchedules().updateOne(
    { _id: quotaScheduleId(scope, messageId), status },
    { $set: { hidden: true }, $unset: { text: '' } },
  )

  return dismissed.matchedCount === 1
}

export async function claimQuotaSchedule(schedule: Schedule, now: Date) {
  return quotaSchedules().findOneAndUpdate(
    {
      _id: schedule._id,
      status: schedule.status,
      checkAt: schedule.checkAt,
      attempt: schedule.attempt ?? { $exists: false },
    },
    {
      $set: {
        status: 'starting',
        attempt: randomUUID(),
        checkAt: new Date(now.getTime() + LAUNCH_LEASE_MS),
      },
    },
    { returnDocument: 'after' },
  )
}

export async function markQuotaDispatching(schedule: Schedule, now: Date) {
  const result = await quotaSchedules().updateOne(
    {
      _id: schedule._id,
      status: 'starting',
      attempt: schedule.attempt,
      checkAt: { $gt: now },
      deadline: { $gt: now },
    },
    { $set: { status: 'dispatching', checkAt: new Date(now.getTime() + LAUNCH_LEASE_MS) } },
  )

  return result.modifiedCount === 1
}

export async function settleQuotaSchedule(
  schedule: Schedule,
  status: 'sent' | 'failed' | 'uncertain',
) {
  await quotaSchedules().updateOne(
    {
      _id: schedule._id,
      status: schedule.status,
      checkAt: schedule.checkAt,
      attempt: schedule.attempt ?? { $exists: false },
    },
    {
      $set: { status },
      $unset: {
        active: '',
        ...(status === 'uncertain' ? {} : { attempt: '' }),
        ...(status === 'sent' ? { text: '' } : {}),
      },
    },
  )
}

export function checkQuotaLater(schedule: Schedule, now: Date, resetAt = schedule.resetAt) {
  const checkAt = new Date(
    Math.min(schedule.deadline.getTime(), Math.max(now.getTime() + 30_000, resetAt.getTime())),
  )

  return quotaSchedules().updateOne(
    {
      _id: schedule._id,
      status: schedule.status,
      checkAt: schedule.checkAt,
      attempt: schedule.attempt ?? { $exists: false },
    },
    { $set: { status: 'waiting', checkAt, resetAt }, $unset: { attempt: '' } },
  )
}
