// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError } from '@/lib/observability'

import { assertAgentMayFire } from '@/mexerica/trigger-guard'
import { assertAgendaCanRun } from '@/mexerica/routine-agenda/review'
import { claimRunNow, releaseRunNow } from '@/mexerica/trigger-run-now'

import { assertTriggerAccess } from '../trigger-access'
import { executeTrigger, fireTrigger } from '../trigger-executor'

import { findManagedTrigger, parseTriggerId } from './shared'

import type { TriggerActor } from '../trigger-access'

/**
 * Fire a trigger now for verification: the fire is queued into its bound Task.
 * Fire-and-forget, matching the public /webhooks/:id endpoint — returning
 * means execution kicked off in the background, NOT that the agent turn
 * finished (which can take minutes).
 * `payloadOverride` substitutes the webhook payload; cron triggers ignore it.
 *
 * Mexerica (MEP-1780): with `requestId`, the same press runs once and returning means the
 * conversation accepted the run, so a refusal reaches the person instead of only the log.
 */
export async function testFireTrigger(
  triggerId: string,
  actor: TriggerActor,
  payloadOverride?: unknown,
  requestId?: string,
): Promise<{ name: string; duplicate?: true }> {
  const trigger = await findManagedTrigger(parseTriggerId(triggerId))

  await assertTriggerAccess(trigger, actor, 'manage')
  assertAgentMayFire(actor)
  assertAgendaCanRun(trigger)

  // A Composio Trigger's test carries only its event name, as no real id exists to read.
  const payload =
    trigger.triggerType === 'webhook'
      ? (payloadOverride ?? { event: 'test_fire', firedAt: new Date().toISOString() })
      : trigger.composio
        ? { event: trigger.composio.event, test: true }
        : undefined

  const failed = (err: unknown) => {
    logError('agent.trigger.test_fire_failed', err, { trigger_id: triggerId })
  }

  if (requestId) {
    if (!(await claimRunNow(trigger._id, requestId))) return { name: trigger.name, duplicate: true }
    try {
      const { run } = await fireTrigger(trigger, payload, { runKind: 'manual', fireId: requestId })

      void run.catch(failed)
    } catch (err) {
      await releaseRunNow(trigger._id, requestId).catch(failed)
      throw err
    }

    return { name: trigger.name }
  }
  void executeTrigger(trigger, payload, { runKind: 'manual' }).catch(failed)

  return { name: trigger.name }
}
