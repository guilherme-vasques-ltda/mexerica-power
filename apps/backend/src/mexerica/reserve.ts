import { randomUUID } from 'node:crypto'

import { botRuntimes } from '@/lib/agent/bot-presence'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { logEvent } from '@/lib/observability'

import { standingAutomation } from './automation-permissions/automation'
import { listPermissions } from './automation-permissions/store'
import { canResume, resetFor } from './reserve-policy'
import { enqueueResume, logRecoveryError, reserveRetryMs } from './reserve-recovery'
import { newestFireOf } from './trigger-start-schedules'
import { nextFireAt } from './trigger-box-prewake'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { fireTrigger } from '@/lib/agent/trigger-executor'
import type { Queue } from 'bullmq'

const leaseMs = 120_000

type Fire = ReturnType<typeof newestFireOf>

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
    active.trigger.personalReads ||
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
  job: Parameters<typeof newestFireOf>[0],
  queue: Queue,
  read = reading,
): Promise<Fire | null> {
  const fire = newestFireOf(job, trigger)
  const { reserve, cronExpression, _id } = trigger

  if (!reserve || !cronExpression || !_id || trigger.personalReads || !fire.cronJob) return fire
  const triggerId = _id.toHexString()
  const now = new Date()
  const revision = trigger.configRevision ?? 0
  const match = {
    _id,
    enabled: true,
    personalReads: { $ne: true as const },
    ...triggerConfigRevisionFilter(revision),
  }

  const { scheduledFor: slot, fireId } = fire

  if (!slot || !fireId) return fire
  if (trigger.reserveSlot && trigger.reserveSlot >= slot) return null
  if (trigger.reserveWait) return fire
  const current = await read(trigger, triggerId, reserve.percent, now).catch(() => undefined)

  if (!current || !(current.reset instanceof Date)) return fire
  const until = current.reset
  const limit = slot.getTime() + reserve.hours * 3600000
  const next = nextFireAt({ triggerId, cronExpression, timeZone: trigger.timeZone }, now)

  if (!next) return fire
  const deadline = new Date(Math.min(limit, next.getTime(), trigger.expiresAt?.getTime() ?? limit))

  if (until >= deadline) return fire
  const held = {
    slot,
    until,
    deadline,
    account: current.account,
    runtime: current.runtime,
    revision,
    fireId,
    cronJob: fire.cronJob,
  }
  const delay = until.getTime() - Date.now()

  if (delay < 5000) return fire
  const saved = await agentTriggers().updateOne(
    {
      ...match,
      reserveWait: { $exists: false },
      $and: [{ $or: [{ reserveSlot: { $exists: false } }, { reserveSlot: { $lt: slot } }] }],
    },
    { $set: { reserveSlot: slot, reserveWait: held }, $unset: { reserveOutcome: true } },
  )

  if (saved.modifiedCount) {
    logEvent('info', 'agent.reserve.wait', { trigger_id: triggerId, delay_ms: delay })
    await enqueueResume(queue, triggerId, held, delay).catch(logRecoveryError)
  }

  return null
}

/** Keep the wait until delivery accepts the original fire id or a terminal outcome is saved. */
export async function resumeReservedFire(
  trigger: AgentTrigger,
  slot: number,
  deliver: typeof fireTrigger,
  read = reading,
  clock = () => new Date(),
): Promise<void> {
  if (!trigger._id || !trigger.reserveWait || !trigger.reserve) return
  const { reserve, reserveWait: held, _id } = trigger
  const claim = randomUUID()
  const now = clock()
  const identity = { _id, 'reserveWait.slot': held.slot, 'reserveWait.revision': held.revision }

  if (held.slot.getTime() !== slot || held.until > now) return

  const acquired = await agentTriggers().updateOne(
    {
      ...identity,
      $or: [
        { 'reserveWait.retryAt': { $exists: false } },
        { 'reserveWait.retryAt': { $lte: now } },
      ],
    },
    {
      $set: {
        'reserveWait.claim': claim,
        'reserveWait.retryAt': new Date(now.getTime() + leaseMs),
      },
    },
  )

  if (!acquired.modifiedCount) return
  const claimed = { ...identity, 'reserveWait.claim': claim }

  const finish = async (status: 'cancelled' | 'failed' | 'accepted') => {
    await agentTriggers().updateOne(claimed, {
      $unset: { reserveWait: true },
      ...(status === 'accepted'
        ? { $max: { lastFiredAt: clock() } }
        : { $set: { reserveOutcome: { status, slot: held.slot } } }),
    })
  }
  const beforeDeadline = () => clock() < held.deadline
  const ready = {
    ...claimed,
    enabled: true,
    personalReads: { $ne: true as const },
    ...triggerConfigRevisionFilter(held.revision),
  }

  if (
    !trigger.enabled ||
    trigger.personalReads ||
    !held.cronJob ||
    held.revision !== (trigger.configRevision ?? 0) ||
    (trigger.expiresAt && trigger.expiresAt <= now)
  ) {
    await finish('cancelled')

    return
  }
  if (!beforeDeadline()) {
    await finish('failed')

    return
  }

  let run: Promise<unknown> | undefined

  try {
    const current = await read(trigger, _id.toHexString(), reserve.percent, now)

    if (current && (current.account !== held.account || current.runtime !== held.runtime)) {
      await finish('cancelled')

      return
    }
    if (current && canResume(held, clock(), current)) {
      const latest = await agentTriggers().findOne(ready)

      if (!latest || (latest.expiresAt && latest.expiresAt <= clock())) {
        await finish('cancelled')

        return
      }
      if (beforeDeadline()) {
        const delivery = await deliver(latest, undefined, {
          runKind: 'scheduled',
          cronJob: held.cronJob,
          scheduledFor: held.slot,
          fireId: held.fireId,
        })

        run = delivery.run
        // The existing turn handler deduplicates this id in the pending list and conversation.
        // The scheduler continues waiting for the turn below, while the reservation records acceptance.
        void run.catch(() => undefined)
        await finish(delivery.skipped ? 'cancelled' : 'accepted')
      }
    }
  } catch (error) {
    logRecoveryError(error)
  }
  if (run) {
    await run

    return
  }
  if (!beforeDeadline()) {
    await finish('failed')

    return
  }
  await agentTriggers().updateOne(claimed, {
    $unset: { 'reserveWait.claim': true },
    $set: {
      'reserveWait.retryAt': new Date(
        Math.min(clock().getTime() + reserveRetryMs, held.deadline.getTime()),
      ),
    },
  })
}
