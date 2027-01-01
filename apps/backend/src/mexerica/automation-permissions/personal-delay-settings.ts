// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import {
  agentTriggers,
  triggerConfigRevisionFilter,
  triggerScheduleSince,
} from '@/lib/agent/trigger-db'
import { changedBy, writeTrigger } from '@/lib/agent/trigger-history'

import { PERSONAL_DELAY_MINUTES } from './personal-delay'
import { changed } from './personal-review'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

export const privateDelaySettings = z
  .object({
    editorRevision: z.int().nonnegative(),
    minutes: z.literal(PERSONAL_DELAY_MINUTES).nullable(),
  })
  .strict()

export async function setPrivateDelay(
  before: AgentTrigger,
  { editorRevision, minutes }: z.output<typeof privateDelaySettings>,
) {
  if (!before.personalReads || (before.configRevision ?? 0) !== editorRevision) throw changed()
  if ((before.personalReadMaxDelayMinutes ?? null) === minutes) return { revision: editorRevision }
  const revision = editorRevision + 1
  const after = { ...before, updatedAt: new Date(), configRevision: revision }

  if (minutes === null) delete after.personalReadMaxDelayMinutes
  else after.personalReadMaxDelayMinutes = minutes

  const saved = await writeTrigger(
    { before, after, by: changedBy(before.userId) },
    async (session) =>
      (
        await agentTriggers().updateOne(
          {
            _id: before._id,
            teamId: before.teamId,
            userId: before.userId,
            personalReads: true,
            ...triggerConfigRevisionFilter(editorRevision),
          },
          {
            $set: {
              updatedAt: after.updatedAt,
              scheduleEffectiveAt: triggerScheduleSince(before),
              ...(minutes !== null ? { personalReadMaxDelayMinutes: minutes } : {}),
            },
            ...(minutes === null ? { $unset: { personalReadMaxDelayMinutes: '' } } : {}),
            $inc: { configRevision: 1 },
          },
          { session },
        )
      ).matchedCount === 1,
  )

  if (!saved) throw changed()

  return { revision }
}
