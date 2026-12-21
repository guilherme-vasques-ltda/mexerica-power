// Mexerica (MEP-1570): a schedule whose conversation runs on a paused Box wakes it 2 minutes
// before its fire, so the turn starts on time instead of meeting an offline computer and waiting
// for the queue to wake it. One delayed job per Trigger and slot, its id made of both, so two
// replicas or a schedule saved twice never wake it twice. Waking reuses wakeOfflineBox: only a
// Box, only while it is offline, within the team's vCPU limit; never another kind of computer.
// Each fire schedules the wake for the next one, so a lost job only loses one early wake: the
// fire itself still wakes the Box, as the queue did before.
// The job carries `prewakeOf`, never `triggerId`: a worker from before this change reads a job it
// does not know as a cron fire by its `triggerId`, and would run the routine early.
// Nothing here pauses a Box again. The free Box sweep pauses one nobody used for 30 minutes and
// whose agents are not mid-turn (box-free-sweep); a Box on a plan stays on until a person pauses
// it, exactly as it does today after a turn or a queued message wakes it.
import { boxesReachable } from '@/lib/agent/devices/box-instabox-client'
import { CRON_TIME_ZONE, parseUtcCron, spreadWithinMinute } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import type { Placement } from './trigger-box-prewake-placement'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

export const BOX_PREWAKE_JOB = 'box-prewake'
export const BOX_PREWAKE_LEAD_MS = 2 * 60_000

export type BoxPrewakeData = { prewakeOf: string; fireAt: string }

type PrewakeJob = { id?: string; name: string; data: unknown; remove: () => Promise<void> }

/** The part of the BullMQ queue this uses. */
export type PrewakeQueue = {
  add: (
    name: string,
    data: BoxPrewakeData,
    opts: {
      jobId: string
      delay: number
      attempts: number
      removeOnComplete: number
      removeOnFail: number
    },
  ) => Promise<unknown>
  getDelayed: () => Promise<PrewakeJob[]>
}

type CronTrigger = { triggerId: string; cronExpression: string; timeZone?: string }

export type PrewakeDeps = {
  /** Whether this deployment can start an existing Box at all. */
  boxes: () => boolean
  trigger: (triggerId: string) => Promise<AgentTrigger | null>
  /**
   * Where the fire would run, resolved now as the fire resolves it: the Task is the Trigger's
   * team's and not archived, its owner still a member (trigger-executor-authorization), and the
   * owner may still use that computer and agent (resolveConversationChatRuntime). Offline is
   * the placement that resolution just authorized; anything it refuses is `refused`.
   */
  placement: (trigger: AgentTrigger) => Promise<Placement>
  /** Whether that runtime is on a Box (a machine Mexerica rents), not a person's computer. */
  onBox: (runtimeId: string | undefined) => Promise<boolean>
  /** wakeOfflineBox: true when it started waking an offline Box. */
  wake: (runtimeId: string | undefined) => Promise<boolean>
  now: () => number
}

const defaultDeps: PrewakeDeps = {
  boxes: boxesReachable,
  trigger: async (triggerId) => {
    const { ObjectId } = await import('mongodb')
    const { agentTriggers } = await import('@/lib/agent/trigger-db')

    return ObjectId.isValid(triggerId)
      ? agentTriggers().findOne({ _id: new ObjectId(triggerId) })
      : null
  },
  placement: async (trigger) =>
    (await import('./trigger-box-prewake-placement')).firePlacement(trigger),
  onBox: async (runtimeId) => {
    const { parseLocalRuntimeId } = await import('@/lib/agent/devices/local-runtime/address')
    const { getAgentDevice } = await import('@/lib/agent/devices/store')
    const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

    return Boolean(ref && (await getAgentDevice(ref.userId, ref.deviceId))?.box?.sandboxId)
  },
  wake: async (runtimeId) => {
    const { wakeOfflineBox } = await import('@/lib/agent/devices/box-wake')

    return wakeOfflineBox(runtimeId)
  },
  now: () => Date.now(),
}

let deps: PrewakeDeps = defaultDeps

/** Tests swap what the prewake reads and calls; no argument puts the real ones back. */
export function setPrewakeDeps(next?: Partial<PrewakeDeps>): void {
  deps = { ...defaultDeps, ...next }
}

/** The Trigger's next fire after `after`, as the scheduler fires it (zone, DST and spread). */
export function nextFireAt({ triggerId, cronExpression, timeZone }: CronTrigger, after: Date) {
  try {
    return parseUtcCron(
      spreadWithinMinute(triggerId, cronExpression),
      after,
      timeZone ?? CRON_TIME_ZONE,
    )
      .next()
      .toDate()
  } catch {
    return
  }
}

/** The same for the same Trigger and slot. BullMQ refuses `:` in a custom id. */
export function prewakeJobId(triggerId: string, fireAt: Date): string {
  return `${BOX_PREWAKE_JOB}-${triggerId}-${String(fireAt.getTime())}`
}

type WakeableTrigger = AgentTrigger & { cronExpression: string; targetSessionId: string }

/**
 * Whether a fire of this Trigger may wake its Box early. A zero-token gate or a precheck may
 * still decide not to run it, which is only known at the fire: there the queue wakes the Box.
 */
function mayWake(trigger: AgentTrigger | null, at: number): trigger is WakeableTrigger {
  return Boolean(
    trigger?.enabled &&
    trigger.triggerType === 'cron' &&
    trigger.cronExpression &&
    trigger.targetSessionId &&
    !trigger.scheduledGate &&
    !trigger.precheck &&
    !(trigger.expiresAt && trigger.expiresAt.getTime() <= at),
  )
}

/**
 * Schedules the wake for the Trigger's next fire, when that fire may run on a Box; a slot
 * already scheduled is kept. `atFire`: called from a fire, which wakes the Box itself, so a
 * next fire within 2 minutes needs no early wake (an every-minute schedule keeps it awake).
 */
export async function schedulePrewake(
  queue: PrewakeQueue,
  { triggerId }: { triggerId: string },
  { atFire = false } = {},
): Promise<string | undefined> {
  if (!deps.boxes()) return undefined
  const now = deps.now()
  const trigger = await deps.trigger(triggerId)

  if (!mayWake(trigger, now)) return undefined
  const fireAt = nextFireAt(
    { triggerId, cronExpression: trigger.cronExpression, timeZone: trigger.timeZone },
    new Date(now),
  )

  if (!fireAt || (trigger.expiresAt && trigger.expiresAt <= fireAt)) return undefined
  const delay = fireAt.getTime() - BOX_PREWAKE_LEAD_MS - now

  if (atFire && delay <= 0) return undefined
  const placement = await deps.placement(trigger)

  if ('refused' in placement || !(await deps.onBox(placement.runtimeId))) return undefined
  const jobId = prewakeJobId(triggerId, fireAt)

  await queue.add(
    BOX_PREWAKE_JOB,
    { prewakeOf: triggerId, fireAt: fireAt.toISOString() },
    // A fire less than 2 minutes away is woken for now.
    { jobId, delay: Math.max(0, delay), attempts: 1, removeOnComplete: 100, removeOnFail: 50 },
  )

  return jobId
}

/** Drops the Trigger's pending wakes, but `keep`. */
export async function dropPrewakes(
  queue: PrewakeQueue,
  triggerId: string,
  keep?: string,
): Promise<number> {
  let dropped = 0

  for (const job of await queue.getDelayed()) {
    if (job.name !== BOX_PREWAKE_JOB || job.id === keep) continue
    if ((job.data as Partial<BoxPrewakeData>).prewakeOf !== triggerId) continue
    await job.remove()
    dropped += 1
  }

  return dropped
}

/**
 * Its schedule was set or changed: the wake for the new next fire, and none for an old one. A
 * failure only logs: the Trigger is saved and fires anyway, and its fire wakes the Box then.
 */
export async function reschedulePrewake(
  queue: PrewakeQueue,
  trigger: CronTrigger,
  { drop = true } = {},
): Promise<void> {
  try {
    const keep = await schedulePrewake(queue, trigger)

    if (drop) await dropPrewakes(queue, trigger.triggerId, keep)
  } catch (error) {
    logError('agent.trigger.box_prewake_schedule_failed', error, { trigger_id: trigger.triggerId })
  }
}

/** The Trigger no longer fires on a schedule: its pending wakes go. A failure only logs. */
export async function cancelPrewakes(queue: PrewakeQueue, triggerId: string): Promise<void> {
  await dropPrewakes(queue, triggerId).catch((error: unknown) => {
    logError('agent.trigger.box_prewake_cancel_failed', error, { trigger_id: triggerId })
  })
}

export type PrewakeOutcome = 'woken' | 'not-needed' | 'not-due' | 'stale' | 'refused' | 'failed'

/** Wakes the Trigger's Box only where its fire would run now, after reading that again. */
async function wakeTarget(triggerId: string, trigger: AgentTrigger): Promise<PrewakeOutcome> {
  try {
    const placement = await deps.placement(trigger)

    if ('refused' in placement) {
      logEvent('info', 'agent.trigger.box_prewake_refused', {
        trigger_id: triggerId,
        reason: placement.refused,
      })

      return 'refused'
    }
    if (placement.online || !(await deps.onBox(placement.runtimeId))) return 'not-needed'

    return (await deps.wake(placement.runtimeId)) ? 'woken' : 'not-needed'
  } catch (error) {
    // The team's limit or the provider said no: the fire meets the same answer and reports it.
    if (
      error instanceof AppError &&
      (error.code === 'box_vcpu_limit' || error.code === 'box_unavailable')
    )
      return 'refused'
    logError('agent.trigger.box_prewake_failed', error, { trigger_id: triggerId })

    return 'failed'
  }
}

/**
 * The delayed job: wakes the Box only if its slot is still the Trigger's next fire. A Trigger
 * disabled, deleted, expired, gated or moved since, or a job that ran after its fire, wakes
 * nothing. Never throws, and never schedules: the fire schedules the next wake.
 */
export async function runPrewake({
  prewakeOf: triggerId,
  fireAt,
}: BoxPrewakeData): Promise<PrewakeOutcome> {
  const now = deps.now()
  const trigger = await deps.trigger(triggerId)
  let outcome: PrewakeOutcome = 'not-due'

  if (mayWake(trigger, Date.parse(fireAt))) {
    const next = nextFireAt(
      { triggerId, cronExpression: trigger.cronExpression, timeZone: trigger.timeZone },
      new Date(now),
    )

    outcome = next?.toISOString() === fireAt ? await wakeTarget(triggerId, trigger) : 'stale'
  }
  logEvent('info', 'agent.trigger.box_prewake', { trigger_id: triggerId, fire_at: fireAt, outcome })

  return outcome
}

/**
 * At the fire: the wake for the next slot, and this one's Box woken now if the early wake missed
 * it (scheduled less than 2 minutes before, or lost). Never throws, and the fire does not wait
 * for it: a slow store or provider never holds the turn, and a Box that does not come back
 * still ends as a missed run.
 */
export async function prepareBoxForFire(queue: PrewakeQueue, trigger: AgentTrigger): Promise<void> {
  const triggerId = trigger._id?.toHexString()

  if (!triggerId || !deps.boxes() || !mayWake(trigger, deps.now())) return
  try {
    await schedulePrewake(queue, { triggerId }, { atFire: true })
  } catch (error) {
    logError('agent.trigger.box_prewake_schedule_failed', error, { trigger_id: triggerId })
  }
  // Read again: the Trigger may have changed between the fire's read and now.
  const fresh = await deps.trigger(triggerId).catch(() => null)
  const outcome = mayWake(fresh, deps.now()) ? await wakeTarget(triggerId, fresh) : 'not-due'

  if (outcome === 'woken')
    logEvent('info', 'agent.trigger.box_woken_at_fire', { trigger_id: triggerId })
}
