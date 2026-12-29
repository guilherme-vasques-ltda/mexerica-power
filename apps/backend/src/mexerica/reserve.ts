import { botRuntimes } from '@/lib/agent/bot-presence'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { logEvent } from '@/lib/observability'

import { standingAutomation } from './automation-permissions/automation'
import { listPermissions } from './automation-permissions/store'
import { canResume, resetFor } from './reserve-policy'
import { newestFireOf } from './trigger-start-schedules'
import { nextFireAt } from './trigger-box-prewake'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Queue } from 'bullmq'

type Fire = { runKind: 'scheduled'; fireId?: string; scheduledFor?: Date }

async function reading(
  trigger: AgentTrigger,
  triggerId: string,
  percent: number,
  now: Date,
): Promise<
  | { account: string; runtime: string; revision: number; reset: ReturnType<typeof resetFor> }
  | undefined
> {
  const { teamId, userId } = trigger

  if (!teamId || trigger.itemJobs || trigger.precheck || trigger.scheduledGate?.kind === 'exec')
    return
  const scope = { teamId, userId, triggerId }
  const active = await standingAutomation(scope)

  if (
    active?.state !== 'ready' ||
    !active.trigger.enabled ||
    active.trigger.configRevision !== trigger.configRevision
  )
    return
  if ((await listPermissions(scope)).some((p) => p.basis === active.basis)) return
  const [source] = await botRuntimes(teamId, [active.conversation])
  const account = source?.quota?.accountKey ?? source?.instance?.local?.accountKey

  if (
    !source?.quota ||
    !source.instance ||
    !account ||
    !source.instance.local?.online ||
    source.instance.local.signedIn === false
  )
    return

  return {
    account,
    runtime: source.instance.id,
    revision: trigger.configRevision ?? 0,
    reset: resetFor(source.quota, percent, now),
  }
}

/** A reservation is an owner preference, never a grant. A delayed job alone is not permission to run. */
export async function scheduledWithReserve(
  trigger: AgentTrigger,
  job: Parameters<typeof newestFireOf>[0] & { data: { resumeSlot?: number } },
  queue: Queue,
  read = reading,
): Promise<Fire | null> {
  const fire = newestFireOf(job, trigger)
  const { resumeSlot } = job.data
  const { reserve, cronExpression, _id } = trigger

  if (!reserve || !cronExpression || !_id) return resumeSlot === undefined ? fire : null
  const triggerId = _id.toHexString()
  const now = new Date()
  const revision = trigger.configRevision ?? 0
  const match = { _id, enabled: true, ...triggerConfigRevisionFilter(revision) }

  if (resumeSlot !== undefined) {
    const held = trigger.reserveWait

    if (!held || held.slot.getTime() !== resumeSlot || held.revision !== revision) return null
    const current = await read(trigger, triggerId, reserve.percent, now).catch(() => undefined)
    const run = current && canResume(held, new Date(), current)
    const claim = await agentTriggers().updateOne(
      { ...match, 'reserveWait.slot': held.slot },
      { $unset: { reserveWait: true } },
    )

    if (!claim.modifiedCount) return null
    logEvent('info', 'agent.reserve.finished', {
      trigger_id: triggerId,
      resumed: Boolean(run),
      delay_ms: now.getTime() - resumeSlot,
    })

    return run ? { runKind: 'scheduled', scheduledFor: held.slot, fireId: held.fireId } : null
  }
  const { scheduledFor: slot, fireId } = fire

  if (!slot || !fireId) return fire
  if (trigger.reserveSlot && trigger.reserveSlot >= slot) return null
  const current = await read(trigger, triggerId, reserve.percent, now).catch(() => undefined)

  if (!current || !(current.reset instanceof Date)) return fire
  const until = current.reset
  const deadline = new Date(slot.getTime() + reserve.hours * 3600000)
  const next = nextFireAt({ triggerId, cronExpression, timeZone: trigger.timeZone }, now)

  if (
    !next ||
    next <= until ||
    until >= deadline ||
    (trigger.expiresAt && until >= trigger.expiresAt)
  )
    return fire
  const held = {
    slot,
    until,
    deadline,
    account: current.account,
    runtime: current.runtime,
    revision,
    fireId,
  }
  const delay = until.getTime() - Date.now()

  if (delay < 5000) return fire
  // Enqueue first. An orphaned wake without its matching record is harmless.
  await queue.add(
    'resume-reserve',
    { reserveId: triggerId, resumeSlot: slot.getTime() },
    {
      jobId: `reserve-${triggerId}-${slot.getTime()}-${revision}`,
      delay,
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  )
  const saved = await agentTriggers().updateOne(
    {
      ...match,
      $and: [{ $or: [{ reserveSlot: { $exists: false } }, { reserveSlot: { $lt: slot } }] }],
    },
    { $set: { reserveSlot: slot, reserveWait: held, lastFiredAt: now } },
  )

  if (saved.modifiedCount)
    logEvent('info', 'agent.reserve.wait', { trigger_id: triggerId, delay_ms: delay })

  return null
}
