// Mexerica (MEP-1574, slice 7): the Trigger or Loop a reads gate belongs to, read again at every
// run. The gate that was loaded earlier is never trusted: what is stored now decides.
import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { loops } from '@/mexerica/loops/store'

import type { GateOwnerRef } from './state'
import type { ReadsGate } from './types'

export type LiveSource = { userId: string; teamId: string; gate: ReadsGate }

export type SourceLoader = (
  ref: Pick<GateOwnerRef, 'source' | 'sourceId'>,
) => Promise<LiveSource | null>

export const loadLiveSource: SourceLoader = async ({ source, sourceId }) => {
  if (!ObjectId.isValid(sourceId)) return null
  const _id = new ObjectId(sourceId)

  if (source === 'trigger') {
    const trigger = await agentTriggers().findOne(
      {
        _id,
        enabled: true,
        'scheduledGate.kind': 'reads',
        $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
      },
      { projection: { userId: 1, teamId: 1, scheduledGate: 1 } },
    )

    return trigger?.teamId && trigger.scheduledGate?.kind === 'reads'
      ? { userId: trigger.userId, teamId: trigger.teamId, gate: trigger.scheduledGate }
      : null
  }
  const loop = await loops().findOne(
    { _id, status: 'active', 'scheduledGate.kind': 'reads' },
    { projection: { userId: 1, teamId: 1, scheduledGate: 1 } },
  )

  return loop?.scheduledGate?.kind === 'reads'
    ? { userId: loop.userId, teamId: loop.teamId, gate: loop.scheduledGate }
    : null
}
