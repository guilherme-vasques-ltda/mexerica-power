// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { countingTriggerFailures } from './trigger-auto-pause'
import { runCronTriggerPrecheck } from './trigger-precheck'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { CronPrecheckDeps, PrecheckEvaluation } from './trigger-precheck'

/** Scheduler entrypoint: guards a cron fire with its precheck and failure counter. */
export async function dispatchCronWithPrecheck(
  trigger: AgentTrigger,
  fire: (deliveryKey: string) => Promise<{ run: Promise<unknown> }>,
  timing?: Pick<CronPrecheckDeps, 'scheduledFor' | 'sourceMillis'>,
): Promise<PrecheckEvaluation> {
  if (!trigger._id) throw new Error('dispatchCronWithPrecheck requires a trigger id')
  const triggerId = trigger._id.toHexString()

  return await runCronTriggerPrecheck(
    trigger,
    async (onAccepted, deliveryKey) => {
      await countingTriggerFailures(triggerId, async () => {
        const { run } = await fire(deliveryKey)

        await onAccepted()
        await run
      })
    },
    timing,
  )
}
