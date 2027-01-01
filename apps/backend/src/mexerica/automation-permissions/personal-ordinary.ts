// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { changedBy, writeTrigger } from '@/lib/agent/trigger-history'

import { changed } from './personal-review'
import { revokePersonalGrants } from './personal-store'

import type { PermissionScope } from './store'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

export async function resumeOrdinaryRuns(
  owner: PermissionScope,
  trigger: AgentTrigger,
  editorRevision: number,
) {
  if (!trigger.personalReads || (trigger.configRevision ?? 0) !== editorRevision) throw changed()
  const after = { ...trigger, configRevision: editorRevision + 1, updatedAt: new Date() }

  delete after.personalReads
  delete after.personalReadMaxDelayMinutes
  const resumed = await writeTrigger(
    { before: trigger, after, by: changedBy(owner.userId) },
    async (session) => {
      const update = await agentTriggers().updateOne(
        {
          _id: trigger._id,
          userId: owner.userId,
          teamId: owner.teamId,
          personalReads: true,
          ...triggerConfigRevisionFilter(editorRevision),
        },
        {
          $unset: { personalReads: '', personalReadMaxDelayMinutes: '' },
          $set: { updatedAt: after.updatedAt },
          $inc: { configRevision: 1 },
        },
        { session },
      )

      if (update.matchedCount !== 1) return false
      await revokePersonalGrants(owner, undefined, session)

      return true
    },
  )

  if (!resumed) throw changed()

  return editorRevision + 1
}
