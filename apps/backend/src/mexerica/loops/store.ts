// Loops (MEP-994): one record per check a Bot scheduled on itself. Each wake-up is an `alarm`
// reminder (agent_reminders), so the delivery, its lease and its retries are the reminders' own;
// this record only says which reminder is next and what the checks cost.
import { db } from '@/lib/db'

import { ENDED_RETENTION_MS } from './policy'

import type { LoopStatus } from './policy'
import type { LoopVerdictRecord } from './verdict'
import type { ScheduledGate } from '@/mexerica/scheduled-gate'
import type { ObjectId } from 'mongodb'

export type LoopWake = {
  reminderId: string
  /** When the check was handed to the conversation. */
  at: Date
  /** Tokens of the turn the check started; absent until that turn's usage is found. */
  tokens?: number
  /** Set once the turn's usage was looked for, found or not, so it is looked for once. */
  counted?: boolean
  /** Mexerica (MEP-1207): true when a scheduled gate skipped this check (0 tokens). */
  skippedByGate?: boolean
}

export type Loop = {
  _id: ObjectId
  userId: string
  teamId: string
  sessionId: string
  /** Who was speaking when the Bot scheduled it; the owner when they were. */
  requestedBy: string
  followUpKey?: string
  merge?: { id: string; locale: string; number: number; onClose?: boolean }
  reason: string
  check: string
  status: LoopStatus
  maxChecks: number
  /** Checks already handed to the conversation. */
  checks: number
  /** Mexerica (MEP-1207): checks skipped by `scheduledGate` without waking the LLM. */
  gateSkips?: number
  /** Mexerica (MEP-1207): optional zero-token gate evaluated before waking the Bot. */
  scheduledGate?: ScheduledGate
  deadlineAt: Date
  /** The pending reminder of the next check; absent while none is scheduled. */
  reminderId?: string
  scheduleVersion?: number
  nextCheckAt?: Date
  /** The most recent checks, newest last. */
  wakes: LoopWake[]
  tokens: number
  verdict?: LoopVerdictRecord
  outcome?: string
  endedAt?: Date
  /** Ended loops are removed by a TTL index at this time. */
  expireAt?: Date
  createdAt: Date
  updatedAt: Date
}

export const MAX_WAKES_KEPT = 40

export const loops = () => db().collection<Loop>('mexerica_loops')

export const endedExpiry = (now: Date) => new Date(now.getTime() + ENDED_RETENTION_MS)

export async function setupLoopIndexes(): Promise<void> {
  await loops().createIndex(
    { teamId: 1, userId: 1, sessionId: 1, requestedBy: 1, followUpKey: 1 },
    {
      name: 'unique_open_follow_up',
      unique: true,
      partialFilterExpression: {
        followUpKey: { $type: 'string' },
        status: { $in: ['active', 'paused'] },
      },
    },
  )
  await loops().createIndex({ status: 1, reminderId: 1 }, { name: 'loop_status_reminder' })
  await loops().createIndex({ userId: 1, teamId: 1, status: 1 }, { name: 'loop_owner_status' })
  await loops().createIndex({ sessionId: 1, status: 1 }, { name: 'loop_session_status' })
  await loops().createIndex({ teamId: 1 }, { name: 'loop_team' })
  await loops().createIndex({ expireAt: 1 }, { name: 'loop_expire', expireAfterSeconds: 0 })
}
