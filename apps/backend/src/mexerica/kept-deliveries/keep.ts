// A webhook is answered before its turn runs. It stays on its Trigger until the conversation has it,
// so a server that dies in between leaves it for another one (MEP-1716).
import { config } from '@/config'
import { deliveryRunKind } from '@/lib/agent/conversation-trigger-run'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { fireTrigger } from '@/lib/agent/trigger-executor'
import { wrapHeldDelivery } from '@/lib/agent/trigger-held-claim'
import { logError } from '@/lib/observability'

import { keptEntry } from './entry'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { FiringPayload, HeldDeliveryMeta } from '@/lib/agent/trigger-held-claim'
import type { ObjectId } from 'mongodb'

/** What this server is delivering now, so no other takes it over. */
export const delivering = new Map<string, { triggerId: ObjectId; fireId: string }>()

/** What a claimed window keeps its deliveries under; nothing while this is off. */
export const keepUnder = (fireId: string) => (config.mexericaOwedWakes.enabled ? fireId : undefined)

/** A slow database does not hold the sender's answer; a write that lands later is swept away. */
const KEEP_WITHIN_MS = 500

/** Never holds the delivery back: without it, only a server dying right now would lose it. */
export async function keepDelivery(
  trigger: AgentTrigger,
  payload: unknown,
  meta: HeldDeliveryMeta | undefined,
  fireId: string,
): Promise<void> {
  if (!config.mexericaOwedWakes.enabled) return
  const written = agentTriggers()
    .updateOne(
      { _id: trigger._id, 'keptDeliveries.fireId': { $ne: fireId } },
      {
        $push: {
          keptDeliveries: { ...keptEntry(fireId), deliveries: [wrapHeldDelivery(payload, meta)] },
        },
      },
    )
    .catch((error: unknown) => {
      logError('webhook.keep_failed', error, { trigger_id: String(trigger._id) })
    })

  await Promise.race([written, Bun.sleep(KEEP_WITHIN_MS)])
}

export const forgetKept = (triggerId: ObjectId, fireId: string) =>
  agentTriggers()
    .updateOne({ _id: triggerId }, { $pull: { keptDeliveries: { fireId } } })
    .catch((error: unknown) => {
      logError('webhook.keep_failed', error, { trigger_id: String(triggerId) })
    })

/** Fires what was kept under `fireId`, and lets go of it once its turn is over or was refused. */
export async function fireKept(trigger: AgentTrigger, claim: FiringPayload, fireId: string) {
  const triggerId = trigger._id!
  const done = () => {
    delivering.delete(fireId)

    return forgetKept(triggerId, fireId)
  }

  delivering.set(fireId, { triggerId, fireId })
  try {
    const fired = await fireTrigger(trigger, claim.payload, {
      runKind: deliveryRunKind(trigger.triggerType),
      ...(claim.coalesced
        ? claim.deliveryIds.length > 0 && { deliveryIds: claim.deliveryIds }
        : {
            ...(claim.meta?.deliveryId ? { deliveryId: claim.meta.deliveryId } : {}),
            ...(claim.meta?.source ? { webhookSource: claim.meta.source } : {}),
            ...(claim.meta?.event ? { webhookEvent: claim.meta.event } : {}),
          }),
      fireId,
    })

    void fired.run.then(done, done)

    return fired
  } catch (error) {
    await done()
    throw error
  }
}
