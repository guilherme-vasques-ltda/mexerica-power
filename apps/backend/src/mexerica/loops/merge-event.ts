// The authorized GitHub event only moves the existing alarm. The PR reader verifies the result.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { reminders } from '@/lib/agent/reminders'
import { logError } from '@/lib/observability'

import { loops } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'

export async function advanceMergeAlarm(
  { userId, teamId, sessionId }: Pick<AgentConversation, 'userId' | 'teamId' | 'sessionId'>,
  resourceId: string,
  deliveryId: string,
  now = new Date(),
) {
  if (!config.mexericaLoops || !teamId) return
  const scope = { userId, teamId, sessionId }

  try {
    const loop = await loops().findOne({
      ...scope,
      requestedBy: userId,
      'merge.id': resourceId,
      'merge.onClose': true,
      status: 'active',
      reminderId: { $exists: true },
    })

    if (!loop?.reminderId || !ObjectId.isValid(loop.reminderId)) return
    await reminders().updateOne(
      {
        ...scope,
        _id: new ObjectId(loop.reminderId),
        status: 'pending',
        kind: 'alarm',
        attempts: 0,
        dedupeKey: { $regex: '^loop-merge-' },
        nextAttemptAt: { $gt: now },
        mergeEvent: { $ne: deliveryId },
      },
      { $set: { nextAttemptAt: now, mergeEvent: deliveryId } },
    )
  } catch (error) {
    logError('mexerica.loop.merge_event_failed', error, { team_id: teamId })
  }
}
