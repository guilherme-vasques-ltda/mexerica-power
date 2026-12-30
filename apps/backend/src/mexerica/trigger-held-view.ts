import { config } from '@/config'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

/**
 * A snapshot of deliveries still retained in the trigger document. The current scheduler can
 * take them before a run starts, so neither an empty view nor the time certifies delivery.
 */
export function triggerHeldView(trigger: AgentTrigger, now = new Date()) {
  if (!config.mexericaTriggerHeldView || !trigger.enabled) return undefined
  if (trigger.triggerType !== 'webhook' && trigger.triggerType !== 'composio') return undefined
  const count = Array.isArray(trigger.heldDeliveries) ? trigger.heldDeliveries.length : 0

  if (!count || (trigger.expiresAt && trigger.expiresAt <= now)) return undefined
  const interval = trigger.minIntervalSeconds
  const last = trigger.lastRunAt instanceof Date ? trigger.lastRunAt.getTime() : Number.NaN
  const next = interval && new Date(last + interval * 1000)
  const eligible =
    next instanceof Date && next > now && (!trigger.expiresAt || next < trigger.expiresAt)

  return { count, ...(eligible ? { nextEligibleAt: next.toISOString() } : {}) }
}
