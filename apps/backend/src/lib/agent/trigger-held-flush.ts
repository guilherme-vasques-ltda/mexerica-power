import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { deliveryRunKind } from './conversation-trigger-run'
import { agentTriggers } from './trigger-db'
import { recoverUnresolvedTriggerAdmissions } from './trigger-executions'
import { fireTrigger } from './trigger-executor'
import { TRIGGER_PAUSED } from './trigger-executor-authorization'
import { claimedDeliveryPayload, claimWindow, finishWindowClaim } from './trigger-held-claim'

/** Fires what a Trigger held, once its window has ended. */
export async function flushHeldDeliveries(
  triggerId: string,
  waitAgain: (delayMs: number) => Promise<unknown>,
): Promise<void> {
  const trigger = await agentTriggers().findOne({ _id: new ObjectId(triggerId) })

  if (!trigger) return
  if (!trigger.enabled) {
    if (trigger.claimedDelivery) await finishWindowClaim(trigger, trigger.claimedDelivery.fireId)

    return
  }
  if (!trigger.claimedDelivery && !trigger.heldDeliveries?.length) return
  const claim = trigger.claimedDelivery ?? (await claimWindow(trigger))

  // A delivery claimed the window first and took what was held with it.
  if ('waitSeconds' in claim) {
    await waitAgain(claim.waitSeconds * 1000)

    return
  }
  const deliveries = claim.deliveries.length

  logEvent('info', 'webhook.held_fired', { trigger_id: triggerId, deliveries })
  const result = await fireTrigger(trigger, claimedDeliveryPayload(claim), {
    runKind: deliveryRunKind(trigger.triggerType),
    fireId: claim.fireId,
    deliveryCount: deliveries,
    deliveryIds: claim.deliveryIds,
  }).catch((error: unknown) => {
    if (error instanceof AppError && TRIGGER_PAUSED.has(error.code)) return null
    logError('webhook.held_retry', error, { trigger_id: triggerId, deliveries })
    throw error
  })

  await finishWindowClaim(trigger, claim.fireId)
  // A recovered claim blocked new windows, so deliveries held behind it still need their own fire.
  if (trigger.claimedDelivery && trigger.heldDeliveries?.length) await waitAgain(0)
  if (!result || result.status === 'skipped') return
  void result.run.catch((err: unknown) => {
    logError('webhook.trigger_execution_failed', err, { trigger_id: triggerId })
  })
}

/** Receipts whose process died before acknowledging the window keep their original identity. */
export async function recoverHeldTriggerClaims(
  schedule: (triggerId: string, delayMs: number) => Promise<boolean>,
) {
  await recoverUnresolvedTriggerAdmissions()
  const triggers = agentTriggers().find(
    { 'claimedDelivery.fireId': { $exists: true } },
    { projection: { _id: 1 } },
  )

  for await (const trigger of triggers) await schedule(trigger._id.toHexString(), 0)
}
