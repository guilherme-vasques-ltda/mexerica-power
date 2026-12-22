// One-time checks (MEP-1554): one record per check. Its time is an ordinary reminder
// (agent_reminders), so the clock, the claim and the recovery after a restart are the reminders' own;
// this record holds what to check, the owner's consent and the only state a run may start from.
import { db } from '@/lib/db'

import type { GateOwnerConsent, ScheduledGate } from '../types'
import type { ReadsGateStateRecord } from '../reads/types'
import type { ObjectId } from 'mongodb'

export const CHECK_STATUSES = [
  'proposed',
  'scheduled',
  'running',
  'done',
  'refused',
  'uncertain',
  'expired',
  'cancelled',
] as const
export type CheckStatus = (typeof CHECK_STATUSES)[number]

export type CheckResult = {
  /** `error`: it was tried once and gave no valid answer. */
  outcome: 'match' | 'no_match' | 'error'
  reason: string
  statusCode?: number
  /** The start of a text answer, shown only in a conversation that is the owner's alone. */
  excerpt?: string
}

export type ScheduledCheck = {
  _id: ObjectId
  userId: string
  teamId: string
  sessionId: string
  /** A Bot only proposes: the check waits for its owner. */
  createdBy: 'owner' | 'bot'
  label: string
  gate: ScheduledGate
  /** Checks by reads: where the data stood when it was scheduled. */
  baseline?: ReadsGateStateRecord
  dueAt: Date
  status: CheckStatus
  consent?: GateOwnerConsent
  reminderId?: string
  startedAt?: Date
  result?: CheckResult
  /** Set once the result is in the conversation. */
  noticedAt?: Date
  expireAt: Date
  createdAt: Date
  updatedAt: Date
}

export const scheduledChecks = () => db().collection<ScheduledCheck>('mexerica_scheduled_checks')

export async function setupScheduledCheckIndexes(): Promise<void> {
  await scheduledChecks().createIndex(
    { reminderId: 1 },
    { name: 'scheduled_check_reminder', sparse: true },
  )
  await scheduledChecks().createIndex(
    { userId: 1, teamId: 1, status: 1 },
    { name: 'scheduled_check_owner_status' },
  )
  await scheduledChecks().createIndex({ teamId: 1 }, { name: 'scheduled_check_team' })
  await scheduledChecks().createIndex(
    { expireAt: 1 },
    { name: 'scheduled_check_expire', expireAfterSeconds: 0 },
  )
}
