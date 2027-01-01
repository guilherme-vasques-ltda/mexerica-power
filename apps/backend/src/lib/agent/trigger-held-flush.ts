// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { logError, logEvent } from '@/lib/observability'
import { fireKept, keepUnder } from '@/mexerica/kept-deliveries/keep'

import { agentTriggers } from './trigger-db'
import { claimWindow, unwrapHeldDelivery } from './trigger-held-claim'

/** Fires what a Trigger held, once its window has ended. */
export async function flushHeldDeliveries(
  triggerId: string,
  waitAgain: (delayMs: number) => Promise<unknown>,
): Promise<void> {
  const trigger = await agentTriggers().findOne({ _id: new ObjectId(triggerId) })

  if (!trigger?.enabled || !trigger.heldDeliveries?.length) return
  // One delivery held alone keeps the id its sender's retry is known by.
  const alone = trigger.heldDeliveries.length === 1 && unwrapHeldDelivery(trigger.heldDeliveries[0])
  const fireId = (alone && alone.meta?.fireId) || randomUUID()
  const claim = await claimWindow(trigger, undefined, undefined, keepUnder(fireId))

  // A delivery claimed the window first and took what was held with it.
  if ('waitSeconds' in claim) {
    await waitAgain(claim.waitSeconds * 1000)

    return
  }
  const deliveries = (claim.payload as { coalesced?: number } | undefined)?.coalesced ?? 1

  logEvent('info', 'webhook.held_fired', { trigger_id: triggerId, deliveries })
  const { run } = await fireKept(trigger, claim, fireId).catch((error: unknown) => {
    logError('webhook.held_lost', error, { trigger_id: triggerId, deliveries })

    throw error
  })

  void run.catch((err: unknown) => {
    logError('webhook.trigger_execution_failed', err, { trigger_id: triggerId })
  })
}
