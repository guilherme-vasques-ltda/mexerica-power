// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'
import { sweepRoutineReconnects } from '@/mexerica/routine-reconnect/decide'
import { notifyNudge } from '@/lib/push/notify-entry'

import {
  agentTriggers,
  liveTriggerShapeFilter,
  triggerConfigRevisionFilter,
  triggerScheduleSince,
} from './trigger-db'
import { alertMissedRun } from './trigger-missed-alert'
import {
  anomalyOutcome,
  recordDroppedFireOnce,
  writeRunAnomaly,
  writeRunSettled,
} from './trigger-anomaly-write'
import {
  droppedFireOf,
  latestOccurrenceAtOrBefore,
  scheduledAnomalyId,
} from './trigger-run-anomalies'

import type { MessageMetadata } from './message-metadata'
import type { AgentTrigger } from './trigger-db'
import type { DroppedFire, FireMessage, TriggerRunAnomalyReason } from './trigger-run-anomalies'
import type { Collection } from 'mongodb'

export { scheduledFireStamp } from './trigger-run-anomalies'

/** A fire counts as missed only once it is this overdue, so a slow queue is not reported. */
export const MISSED_RUN_GRACE_MS = 15 * 60 * 1000
const SWEEP_INTERVAL_MS = 5 * 60 * 1000

/**
 * The scheduled time of a fire that was due and never happened, else null.
 * Rows without `lastFiredAt` can only report fires due since this process started
 * (`legacyFloor`), since `lastRunAt` misses failed or still-running turns.
 */
export function findMissedRun(
  trigger: Pick<
    AgentTrigger,
    | 'enabled'
    | 'triggerType'
    | 'cronExpression'
    | 'timeZone'
    | 'expiresAt'
    | 'createdAt'
    | 'updatedAt'
    | 'scheduleEffectiveAt'
    | 'lastFiredAt'
    | 'lastRunAt'
    | 'reserveSlot'
  >,
  now: Date,
  legacyFloor: Date,
): Date | null {
  if (!trigger.enabled || trigger.triggerType !== 'cron' || !trigger.cronExpression) return null
  if (trigger.expiresAt && trigger.expiresAt.getTime() <= now.getTime()) return null
  const expected = latestOccurrenceAtOrBefore(
    trigger.cronExpression,
    trigger.timeZone,
    new Date(now.getTime() - MISSED_RUN_GRACE_MS),
  )

  if (!expected || expected < triggerScheduleSince(trigger)) return null
  if (trigger.reserveSlot && expected <= trigger.reserveSlot) return null
  if (!trigger.lastFiredAt && expected.getTime() < legacyFloor.getTime()) return null
  const lastFire = trigger.lastFiredAt ?? trigger.lastRunAt

  if (lastFire && lastFire.getTime() >= expected.getTime()) return null

  return expected
}

export type MissedRunSweepDeps = {
  triggers: Pick<Collection<AgentTrigger>, 'find' | 'findOneAndUpdate'>
  notify: typeof notifyNudge
}

/**
 * Claims one missed occurrence and says whether it opened an outage. The
 * filter re-checks what the decision rested on (configuration revision, no
 * fire since), so an edit or fire that landed meanwhile, or another
 * replica's claim of the same occurrence, matches nothing. The same write adds
 * it to the run history; a slot already there is never claimed again, though a
 * Run now clears `missedRunAt`.
 */
async function claimMissedRun(
  trigger: AgentTrigger,
  expected: Date,
  deps: MissedRunSweepDeps,
): Promise<boolean> {
  const entry = {
    id: scheduledAnomalyId(expected),
    kind: 'scheduled' as const,
    at: expected,
    reason: 'did-not-run' as const,
  }
  const before = await writeRunAnomaly(
    deps.triggers,
    {
      _id: trigger._id,
      enabled: true,
      missedRunAt: { $ne: expected },
      'runAnomalies.id': { $ne: entry.id },
      $and: [
        triggerConfigRevisionFilter(trigger.configRevision ?? 0),
        { $or: [{ lastFiredAt: { $exists: false } }, { lastFiredAt: { $lt: expected } }] },
        { $or: [{ reserveSlot: { $exists: false } }, { reserveSlot: { $lt: expected } }] },
      ],
    },
    entry,
    expected,
    { missedRunAt: 1, runAnomalies: 1 },
  )

  // Only a new entry the history keeps on a Trigger with no marker opens an outage.
  if (!before || before.missedRunAt || anomalyOutcome(before, entry) !== 'added') return false
  await alertMissedRun(trigger, expected, deps)

  return true
}

export const TRIGGER_SENDER_PREFIX = 'trigger:'

/** The Trigger a message is a fire of, if it is one. */
export function triggerIdOf(message: { source?: string; metadata?: MessageMetadata }) {
  const id = message.metadata?.sender?.id

  if (message.source !== 'agent.resource' || !id?.startsWith(TRIGGER_SENDER_PREFIX))
    return undefined
  const triggerId = id.slice(TRIGGER_SENDER_PREFIX.length)

  return ObjectId.isValid(triggerId) ? triggerId : undefined
}

export type TriggerRunDeps = {
  language?: (userId: string) => Promise<string> // saved language for the paused push (MEP-402)
  triggers: Pick<Collection<AgentTrigger>, 'updateOne' | 'findOneAndUpdate' | 'findOne'>
  notify: typeof notifyNudge
}

export const runDeps = (): TriggerRunDeps => ({ triggers: agentTriggers(), notify: notifyNudge })

/**
 * A fire's turn ran: the Trigger ran and a run of failures is over. Apart from that, its slot
 * and outage are settled (writeRunSettled): an outage ends unless it began after the fire
 * arrived (`startedAt`). Each write stands alone, so either may fail without the other.
 */
export async function recordTriggerRan(
  triggerId: string,
  deps = runDeps(),
  dueAt?: Date,
  startedAt = new Date(),
): Promise<void> {
  await deps.triggers.updateOne(
    { _id: new ObjectId(triggerId) },
    { $set: { lastRunAt: new Date() }, $unset: { failedRunCount: '' } },
  )
  await writeRunSettled(deps.triggers, triggerId, startedAt, dueAt)
}

/**
 * A fire reached the worker and was dropped: its computer stayed offline, or a
 * restart cut it off after a tool ran. Only the first of an outage finds no
 * earlier `missedRunAt` and alerts; the run that ends it clears it. `cause`
 * picks what the owner is told. See recordDroppedFireOnce for the history.
 */
export async function recordDroppedFire(
  triggerId: string,
  fire: DroppedFire,
  deps = runDeps(),
  cause: TriggerRunAnomalyReason = 'did-not-run',
  missingTool = false,
): Promise<void> {
  const { before, entry, opened } = await recordDroppedFireOnce(
    deps.triggers,
    triggerId,
    fire,
    cause,
  )
  // A fire that never started was due at its slot; one cut off started when it arrived.
  const when = cause === 'did-not-run' && fire.dueAt ? entry.at : fire.firedAt

  if (before && opened) await alertMissedRun(before, when, deps, cause, missingTool)
}

/**
 * Keeps `missedRunAt` at the latest missed fire, claimed once per occurrence
 * across replicas, and alerts once per outage: only the claim that finds no
 * earlier `missedRunAt` notifies. A run clears it, so the next outage alerts
 * again. One failing row is logged and skipped. Returns the alerts raised.
 */
export async function sweepMissedTriggerRuns(
  legacyFloor: Date,
  now = new Date(),
  deps: MissedRunSweepDeps = { triggers: agentTriggers(), notify: notifyNudge },
): Promise<number> {
  const candidates = await deps.triggers
    .find({
      ...liveTriggerShapeFilter,
      triggerType: 'cron',
      enabled: true,
      $or: [
        { lastFiredAt: { $exists: false } },
        { lastFiredAt: { $lt: new Date(now.getTime() - MISSED_RUN_GRACE_MS) } },
      ],
    })
    .toArray()
  let alerted = 0

  for (const trigger of candidates) {
    // Keep long cron lists from blocking the event loop.
    await new Promise((resolve) => setImmediate(resolve))
    try {
      const expected = findMissedRun(trigger, now, legacyFloor)

      if (trigger._id && expected && (await claimMissedRun(trigger, expected, deps))) alerted += 1
    } catch (err) {
      logError('agent.trigger.missed_run_failed', err, { trigger_id: trigger._id?.toString() })
    }
  }

  return alerted
}

export type Delivered = { source?: string; metadata?: MessageMetadata } & FireMessage

/** Each Trigger slot among a turn's fires, with when its latest fire there arrived. */
export function firesBySlot(messages: readonly Delivered[]) {
  const slots = new Map<string, { id: string; dueAt?: Date; startedAt: Date }>()

  for (const message of messages) {
    const id = triggerIdOf(message)

    if (!id) continue
    const { dueAt, firedAt } = droppedFireOf(id, message)
    const key = `${id} ${message.scheduledFor ?? ''}`
    const latest = Math.max(firedAt.getTime(), slots.get(key)?.startedAt.getTime() ?? 0)

    slots.set(key, { id, startedAt: new Date(latest), ...(dueAt ? { dueAt } : {}) })
  }

  return [...slots.values()]
}

/** The fires among the messages of a turn that ran, each with its slot and when it arrived. */
export async function recordFiresRan(messages: readonly Delivered[]): Promise<void> {
  for (const { id, dueAt, startedAt } of firesBySlot(messages))
    await recordTriggerRan(id, runDeps(), dueAt, startedAt)
}

/**
 * The fires among the messages of a turn that a restart cut off after a tool ran. They started,
 * but are not run again: a dropped fire the owner hears of once (not again when a sweep already
 * told of its slot), kept on that slot's entry, and whose marker the next good run clears.
 */
export async function recordFiresDropped(messages: readonly Delivered[]): Promise<void> {
  for (const message of messages) {
    const id = triggerIdOf(message)

    if (!id) continue
    try {
      await recordDroppedFire(id, droppedFireOf(id, message), runDeps(), 'cut-off-after-tools')
    } catch (err) {
      // The requeue of the rest of the batch must not wait on one failed write.
      logError('agent.trigger.dropped_fire_record_failed', err, { trigger_id: id })
    }
  }
}

let sweepTimer: ReturnType<typeof setInterval> | undefined
let sweeping = false

/** Plain in-process interval, deliberately not a queue job: a stuck queue must not silence it. */
export function startMissedRunDetector(): void {
  if (sweepTimer) return
  const startedAt = new Date()
  const reconnect = () =>
    sweepRoutineReconnects().catch((err: unknown) => {
      logError('agent.trigger.reconnect_sweep_failed', err)
    })

  void reconnect()
  sweepTimer = setInterval(() => {
    if (sweeping) return
    sweeping = true
    void Promise.all([
      reconnect(),
      sweepMissedTriggerRuns(startedAt).catch((err: unknown) => {
        logError('agent.trigger.missed_run_sweep_failed', err)
      }),
    ]).finally(() => {
      sweeping = false
    })
  }, SWEEP_INTERVAL_MS)
  sweepTimer.unref()
}

export function stopMissedRunDetector(): void {
  if (sweepTimer) clearInterval(sweepTimer)
  sweepTimer = undefined
}
