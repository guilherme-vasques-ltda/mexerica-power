import { ObjectId } from 'mongodb'

import { botRuntimes } from '@/lib/agent/bot-presence'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { logEvent } from '@/lib/observability'

import { standingAutomation } from './automation-permissions/automation'
import { listPermissions } from './automation-permissions/store'
import { runtimeReserve } from './reserve-policy'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ReservedFire } from './reserve-policy'

export async function readReserveBalance(
  trigger: AgentTrigger,
  triggerId: string,
  percent: number,
  now: Date,
) {
  const { teamId, userId } = trigger

  if (!teamId || trigger.itemJobs || trigger.precheck || trigger.scheduledGate?.kind === 'exec')
    return
  const scope = { teamId, userId, triggerId }
  const active = await standingAutomation(scope)

  if (
    active?.state !== 'ready' ||
    active.trigger.personalReads ||
    !active.trigger.enabled ||
    active.trigger.configRevision !== trigger.configRevision
  )
    return
  if ((await listPermissions(scope)).some((p) => p.basis === active.basis)) return
  const [source] = await botRuntimes(teamId, [active.conversation])
  const measured = runtimeReserve(source, percent, now)

  return measured && { ...measured, revision: trigger.configRevision ?? 0 }
}

/**
 * A reserved fire queued behind another turn cannot run using an expired deadline or old
 * balance and permissions. The ordinary queue still admits and runs all its other messages.
 */
export async function reservedFireStands(
  triggerId: string,
  sessionId: string,
  fire: ReservedFire,
  read = readReserveBalance,
  clock = () => new Date(),
): Promise<boolean> {
  const deadline = Date.parse(fire.deadline)
  const now = clock()

  if (!Number.isFinite(deadline) || deadline <= now.getTime()) return false
  const filter = {
    _id: new ObjectId(triggerId),
    targetSessionId: sessionId,
    triggerType: 'cron' as const,
    enabled: true,
    personalReads: { $ne: true as const },
    ...triggerConfigRevisionFilter(fire.revision),
  }
  const trigger = await agentTriggers().findOne(filter)

  if (!trigger?.reserve || (trigger.expiresAt && trigger.expiresAt <= now)) return false
  const balance = await read(trigger, triggerId, trigger.reserve.percent, now)

  if (
    balance?.reset !== 'ready' ||
    balance.account !== fire.account ||
    balance.runtime !== fire.runtime ||
    balance.revision !== fire.revision
  )
    return false
  const current = await agentTriggers().findOne(filter, { projection: { expiresAt: 1 } })
  const checkedAt = clock()

  return (
    !!current &&
    (!current.expiresAt || current.expiresAt > checkedAt) &&
    deadline > checkedAt.getTime()
  )
}

/** Record a later refusal without overwriting a newer scheduled wait. */
export async function recordReservedFireDrop(
  triggerId: string,
  scheduledFor: string | undefined,
  deadline: string,
) {
  const slot = new Date(scheduledFor ?? '')

  if (!ObjectId.isValid(triggerId) || !Number.isFinite(slot.getTime())) return
  const status = Date.parse(deadline) <= Date.now() ? 'failed' : 'cancelled'

  await agentTriggers()
    .updateOne(
      { _id: new ObjectId(triggerId), reserveSlot: slot },
      { $set: { reserveOutcome: { slot, status } } },
    )
    .catch(() => logEvent('warn', 'agent.reserve.drop_history_failed', { trigger_id: triggerId }))
}
