// Mexerica (MEP-1574, slice 7): the Trigger a reads gate belongs to, read again at every
// run. The gate that was loaded earlier is never trusted: what is stored now decides.
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'

import type { GateOwnerRef } from './state'
import type { ReadsGate } from './types'

export type LiveSource = {
  userId: string
  teamId: string
  timeZone?: string
  gate: ReadsGate
  targetSessionId?: string
}

export type SourceLoader = (
  ref: Pick<GateOwnerRef, 'source' | 'sourceId'>,
) => Promise<LiveSource | null>

export const loadLiveSource: SourceLoader = async ({ source, sourceId }) => {
  if (source !== 'trigger' || !ObjectId.isValid(sourceId)) return null
  const trigger = await agentTriggers().findOne(
    {
      _id: new ObjectId(sourceId),
      enabled: true,
      'scheduledGate.kind': 'reads',
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
    },
    {
      projection: {
        userId: 1,
        teamId: 1,
        scheduledGate: 1,
        timeZone: 1,
        triggerType: 1,
        targetSessionId: 1,
      },
    },
  )

  if (
    trigger?.scheduledGate?.kind === 'reads' &&
    trigger.scheduledGate.steps?.some((step) => step.op === 'people_date') &&
    trigger.triggerType !== 'cron'
  )
    return null

  return trigger?.teamId && trigger.scheduledGate?.kind === 'reads'
    ? {
        userId: trigger.userId,
        teamId: trigger.teamId,
        gate: trigger.scheduledGate,
        timeZone: trigger.timeZone,
        ...(trigger.targetSessionId ? { targetSessionId: trigger.targetSessionId } : {}),
      }
    : null
}
