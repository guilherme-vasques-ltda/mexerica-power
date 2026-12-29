// Mexerica: the cron schedules at the start of the server. Redis keeps them while the server is
// down, so a start checks each one and writes again only those that are not what their Trigger
// says now. Writing all of them held the start for about 4 ms per Trigger on the whole server.
// Any doubt writes it again, which is what every start used to do.
import { isDeepStrictEqual } from 'node:util'

import { ObjectId } from 'mongodb'

import { agentTriggers, liveTriggerShapeFilter } from '@/lib/agent/trigger-db'
import {
  latestOccurrenceAtOrBefore,
  scheduledFireOf,
  scheduledSlot,
} from '@/lib/agent/trigger-run-anomalies'
import { CRON_TIME_ZONE, spreadWithinMinute } from '@/lib/cron'

import { nextFireAt, reschedulePrewake } from './trigger-box-prewake'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Queue } from 'bullmq'

type CronTrigger = { triggerId: string; cronExpression: string; timeZone?: string }

const SCHEDULE_PREFIX = 'trigger:'
/** How many Triggers a start works on at once. */
const START_BATCH = 100

export const cronScheduleId = (triggerId: string) => `${SCHEDULE_PREFIX}${triggerId}`

/** A Trigger's schedule: what saving one writes and what a start compares Redis with. */
const cronSchedule = ({ triggerId, cronExpression, timeZone = CRON_TIME_ZONE }: CronTrigger) => ({
  // Within the scheduled minute: hourly Triggers otherwise all start at :00:00 together.
  repeat: { pattern: spreadWithinMinute(triggerId, cronExpression), tz: timeZone },
  job: {
    name: 'run-trigger',
    data: { triggerId },
    opts: { attempts: 1, removeOnComplete: 100, removeOnFail: 50 },
  },
})

export async function upsertCronSchedule(queue: Queue, trigger: CronTrigger): Promise<void> {
  const { repeat, job } = cronSchedule(trigger)

  await queue.upsertJobScheduler(cronScheduleId(trigger.triggerId), repeat, job)
}

/**
 * The fire a job is when the worker takes it. BullMQ keeps one job per schedule and sets the next
 * only now, so a late job stands for every fire that came due while it waited: it runs once, as
 * the newest of them. The older ones are skipped.
 */
type CronFireJob = Parameters<typeof scheduledFireOf>[0] & {
  name?: string
  repeatJobKey?: string
  opts: { repeat?: { pattern?: string; tz?: string } }
}

export function newestFireOf(job: CronFireJob, trigger: AgentTrigger) {
  const { _id, cronExpression, timeZone = CRON_TIME_ZONE } = trigger
  const fire = {
    ...scheduledFireOf(job),
    ...(trigger.personalReads && isOwnCronFire(job, trigger) ? { cronJob: true as const } : {}),
  }

  if (!_id || !cronExpression) return fire
  const pattern = spreadWithinMinute(_id.toHexString(), cronExpression)
  const latest = latestOccurrenceAtOrBefore(pattern, timeZone, new Date())
  const newest = latest && scheduledSlot(latest.getTime())

  return fire.scheduledFor && newest && newest > fire.scheduledFor
    ? { ...fire, scheduledFor: newest }
    : fire
}

/** Provenance for a protected fire. Only the worker has the repeat job, including its exact schedule. */
export function isOwnCronFire(job: CronFireJob, trigger: AgentTrigger) {
  if (!trigger._id || !trigger.cronExpression || job.name !== 'run-trigger' || !job.id) return false
  const triggerId = trigger._id.toHexString()
  const { repeat } = cronSchedule({
    triggerId,
    cronExpression: trigger.cronExpression,
    timeZone: trigger.timeZone,
  })

  return (
    job.repeatJobKey === cronScheduleId(triggerId) &&
    typeof job.opts.prevMillis === 'number' &&
    job.opts.repeat?.pattern === repeat.pattern &&
    job.opts.repeat.tz === repeat.tz
  )
}

/** One fire of a schedule: the schedule's id and the time it was set for. */
const slot = (id?: string, at?: number) => `${String(id)}@${String(at)}`

/** The schedules in Redis by id, each with its next fire when that job is really waiting. */
async function readSchedules(queue: Queue) {
  const schedules = await queue.getJobSchedulers()
  const fires = new Map(
    (await queue.getJobs(['delayed', 'waiting']))
      // A job whose content is gone reads as undefined, whatever its type says.
      .filter((job) => Boolean(job))
      .map((job) => [slot(job.repeatJobKey, job.opts.prevMillis), job]),
  )

  return new Map(
    schedules.map((one) => [one.key, { ...one, fire: fires.get(slot(one.key, one.next)) }]),
  )
}

type Kept = Awaited<ReturnType<typeof readSchedules>> extends Map<string, infer One> ? One : never

/**
 * Whether Redis already holds what an upsert would write now: the same schedule, with its next
 * fire at the same time and really waiting. A fire that came due meanwhile is left to the worker,
 * which runs it and schedules the next one; an upsert would drop it.
 */
function isCurrent(trigger: CronTrigger, kept: Kept | undefined): boolean {
  if (!kept?.fire || !kept.next) return false
  const { repeat, job } = cronSchedule(trigger)
  const { name, template, fire, next } = kept
  const sameTime = [kept, fire.opts.repeat].every(
    (one) => one?.pattern === repeat.pattern && one.tz === repeat.tz,
  )

  if (!sameTime || !isDeepStrictEqual({ name, ...template }, job)) return false
  const now = Date.now()

  return next <= now || nextFireAt(trigger, new Date(now))?.getTime() === next
}

/** Brings the schedules in Redis in line with the enabled cron Triggers. */
export async function restoreCronSchedules(queue: Queue) {
  // Redis first: a Trigger another replica edits from here on then either differs, and gets its
  // new schedule, or was read before the edit, and keeps the one that replica writes.
  const kept = await readSchedules(queue)
  const triggers = await agentTriggers()
    .find({ ...liveTriggerShapeFilter, triggerType: 'cron', enabled: true })
    .toArray()
  const written: string[] = []
  const restore = async ({ _id, cronExpression, timeZone }: (typeof triggers)[number]) => {
    if (!cronExpression) return
    const trigger = { triggerId: _id.toString(), cronExpression, timeZone }
    const id = cronScheduleId(trigger.triggerId)

    if (!isCurrent(trigger, kept.get(id))) {
      await upsertCronSchedule(queue, trigger)
      written.push(id)
    }
    await reschedulePrewake(queue, trigger, { drop: false })
  }

  for (let i = 0; i < triggers.length; i += START_BATCH)
    await Promise.all(triggers.slice(i, i + START_BATCH).map(restore))

  return {
    triggers: triggers.length,
    written: written.length,
    removed: await removeOrphans(queue, new Set([...kept.keys(), ...written])),
  }
}

/** Drops the cron schedules whose trigger row is gone or no longer an enabled cron. */
async function removeOrphans(queue: Queue, keys: Set<string>): Promise<number> {
  const live = { ...liveTriggerShapeFilter, triggerType: 'cron' as const, enabled: true }
  const ids = [...keys]
    .filter((key) => key.startsWith(SCHEDULE_PREFIX))
    .map((key) => key.slice(SCHEDULE_PREFIX.length))
    .filter((id) => ObjectId.isValid(id))
  const found = await agentTriggers()
    .find({ ...live, _id: { $in: ids.map((id) => new ObjectId(id)) } }, { projection: { _id: 1 } })
    .toArray()
  const known = new Set(found.map(({ _id }) => _id.toString()))
  let removed = 0

  for (const id of ids) {
    // Asked again right before: a Trigger turned on meanwhile keeps its schedule.
    if (known.has(id) || (await agentTriggers().countDocuments({ ...live, _id: new ObjectId(id) })))
      continue
    await queue.removeJobScheduler(cronScheduleId(id))
    removed += 1
  }

  return removed
}
