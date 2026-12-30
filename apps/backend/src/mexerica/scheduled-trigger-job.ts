import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { executeTrigger, fireTrigger } from '@/lib/agent/trigger-executor'
import { logError } from '@/lib/observability'

import { resumeReservedFire, scheduledWithReserve } from './reserve'
import { RESUME_RESERVE_JOB } from './reserve-recovery'
import { countingTriggerFailures } from './trigger-auto-pause'
import { prepareBoxForFire } from './trigger-box-prewake'
import { dispatchCronWithPrecheck } from './trigger-precheck'

import type { Job, Queue } from 'bullmq'

export async function processScheduledTrigger(job: Job, queue: Queue) {
  const triggerId: string =
    job.name === RESUME_RESERVE_JOB ? job.data.reserveId : job.data.triggerId
  const trigger = await agentTriggers().findOne({ _id: new ObjectId(triggerId) })

  if (trigger?.triggerType !== 'cron') return
  if (job.name === RESUME_RESERVE_JOB)
    return resumeReservedFire(trigger, job.data.resumeSlot, fireTrigger)
  if (!trigger.enabled || (trigger.expiresAt && trigger.expiresAt.getTime() <= Date.now())) return
  const fire = await scheduledWithReserve(trigger, job, queue)

  if (!fire) return

  if (!trigger.personalReads && !trigger.routineAgenda)
    void prepareBoxForFire(queue, trigger).catch((error: unknown) => {
      logError('agent.trigger.box_prewake_failed', error, { trigger_id: triggerId })
    })
  if (trigger.precheck && !trigger.personalReads) {
    await dispatchCronWithPrecheck(trigger, (deliveryKey) =>
      fireTrigger(trigger, undefined, { ...fire, fireId: deliveryKey }),
    )

    return
  }
  // Recorded before the turn so a long or failing turn still counts as fired.
  // A missed run is over only once a turn has run (recordTriggerRan).
  await agentTriggers().updateOne({ _id: trigger._id }, { $set: { lastFiredAt: new Date() } })
  await countingTriggerFailures(triggerId, () => executeTrigger(trigger, undefined, fire))
}
