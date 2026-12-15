// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { logError } from '@/lib/observability'
import { assertAgentMayFire } from '@/mexerica/trigger-guard'

import { assertTriggerAccess } from '../trigger-access'
import { fireTrigger } from '../trigger-executor'

import { findManagedTrigger, parseTriggerId } from './shared'

import type { TriggerActor } from '../trigger-access'

/**
 * Fire a trigger now for verification: the fire is queued into its bound Task.
 * Fire-and-forget, matching the public /webhooks/:id endpoint — returning
 * means execution kicked off in the background, NOT that the agent turn
 * finished (which can take minutes).
 * `payloadOverride` substitutes the webhook payload; cron triggers ignore it.
 */
export async function testFireTrigger(
  triggerId: string,
  actor: TriggerActor,
  payloadOverride?: unknown,
): Promise<{ name: string; skipped?: true; reason?: 'active_turn' }> {
  const trigger = await findManagedTrigger(parseTriggerId(triggerId))

  await assertTriggerAccess(trigger, actor, 'manage')
  assertAgentMayFire(actor)

  // A Composio Trigger's test carries only its event name, as no real id exists to read.
  const payload =
    trigger.triggerType === 'webhook'
      ? (payloadOverride ?? { event: 'test_fire', firedAt: new Date().toISOString() })
      : trigger.composio
        ? { event: trigger.composio.event, test: true }
        : undefined

  const result = await fireTrigger(trigger, payload, { runKind: 'manual' })

  if (result.status === 'skipped')
    return { name: trigger.name, skipped: true, reason: result.reason }
  void result.run.catch((err: unknown) => {
    logError('agent.trigger.test_fire_failed', err, { trigger_id: triggerId })
  })

  return { name: trigger.name }
}
