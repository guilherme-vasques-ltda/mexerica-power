import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { db } from '@/lib/db'

import type { TeamDataEntry } from '../team-data/types'

const COLLECTION = 'mexerica_routine_notices'
const DAY = 86_400_000

export type RoutineNotice = {
  _id: string
  teamId: string
  userId: string
  triggerId: string
  sessionId: string
  revision: string
  state: 'queued' | 'sending' | 'sent' | 'failed' | 'cancelled' | 'limited'
  /** Already counted in the owner's daily limit, so a later try does not count again. */
  counted?: true
  dueAt: Date
  createdAt: Date
  expiresAt: Date
}

export const routineNotices = () => db().collection<RoutineNotice>(COLLECTION)

export function setupRoutineNotices() {
  return Promise.all([
    routineNotices().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    routineNotices().createIndex({ state: 1, dueAt: 1 }),
    routineNotices().createIndex({ triggerId: 1, revision: 1, createdAt: -1 }),
  ])
}

/** One private notice per scheduled occurrence, including a replay delivered by another worker. */
export async function queueRoutineNotice(
  triggerId: string,
  sessionId: string,
  slot: Date,
  now = new Date(),
) {
  if (!ObjectId.isValid(triggerId) || !Number.isFinite(slot.getTime())) return
  const trigger = await agentTriggers().findOne({
    _id: new ObjectId(triggerId),
    targetSessionId: sessionId,
    enabled: true,
    triggerType: 'cron',
    'completionEmail.at': { $lte: slot },
    'completionEmail.sessionId': sessionId,
  })
  const consent = trigger?.completionEmail

  if (!trigger?.teamId || !consent || now.getTime() - slot.getTime() > DAY) return
  const _id = `${triggerId}-${slot.getTime()}`

  await routineNotices().updateOne(
    { _id },
    {
      $setOnInsert: {
        triggerId,
        sessionId,
        teamId: trigger.teamId,
        userId: trigger.userId,
        revision: consent.revision,
        state: 'queued',
        dueAt: now,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 7 * DAY),
      },
    },
    { upsert: true },
  )
}

export const ROUTINE_NOTICE_DATA: TeamDataEntry = {
  collection: COLLECTION,
  holds: 'Delivery status for personal routine notices',
  exported: false,
  why: 'Personal notification consent must be given again on the new server',
  expiresWithin: '7 days',
  eraseTeam: (teamId) => routineNotices().deleteMany({ teamId }),
  eraseAccount: (userId) => routineNotices().deleteMany({ userId }),
}
