import { isLive } from './jobs-model'
import { jobRowId, work, workIndexes } from './work'

import type { JobsDeps } from './jobs-model'
import type { InstanceKey } from './store'
import type { JobRow } from './work'

type Occurrence = {
  jobId: string
  generation: number
  leaseEpoch: number
  runKey: string | null
}

type Resolution = 'executed' | 'not-executed'

/** Keeps the future schedule from reactivation beside the prior occurrence under review. */
export function savePendingSchedule(id: string, schedule: NonNullable<JobRow['nextSchedule']>) {
  return work().updateOne(
    {
      _id: id,
      state: 'uncertain',
      generation: { $lt: schedule.generation },
      $or: [
        { nextSchedule: { $exists: false } },
        { 'nextSchedule.generation': { $lt: schedule.generation } },
      ],
    },
    { $set: { nextSchedule: schedule } },
  )
}

export function pendingJobs(deps: JobsDeps, clock: () => number) {
  async function pending(
    teamId: string,
  ): Promise<(Occurrence & { pluginId: string; instanceId: string })[]> {
    await workIndexes()
    const rows = await work().find({ kind: 'job', teamId, state: 'uncertain' }).toArray()

    return (rows as JobRow[]).map(
      ({ pluginId, instanceId, jobId, generation, leaseEpoch, runKey }) => ({
        pluginId,
        instanceId,
        jobId,
        generation,
        leaseEpoch,
        runKey: runKey ?? null,
      }),
    )
  }

  /** A verified decision applies only to the occurrence that was inspected. */
  async function resolvePending(
    key: InstanceKey,
    { jobId, generation, leaseEpoch, runKey }: Occurrence,
    resolution: Resolution,
  ): Promise<boolean> {
    if (resolution !== 'executed' && resolution !== 'not-executed') return false
    await workIndexes()
    const occurrence = {
      _id: jobRowId(key, jobId),
      kind: 'job',
      state: 'uncertain',
      generation,
      leaseEpoch,
      runKey: runKey === null ? { $exists: false } : runKey,
    } as const
    const job = (await work().findOne(occurrence)) as JobRow | null

    if (!job) return false
    const instance = await deps.instance(key)
    const original = isLive(instance, generation)
    const filter = { ...occurrence, nextSchedule: job.nextSchedule ?? { $exists: false } }

    if (resolution === 'not-executed' && (!original || runKey === null)) return false
    if (!instance || !isLive(instance, instance.generation)) {
      const { deletedCount } = await work().deleteOne(filter)

      return deletedCount === 1
    }
    const schedule = original ? job : job.nextSchedule

    if (schedule?.generation !== instance.generation) return false
    const now = clock()
    const due = schedule.nextRunAt.getTime()
    const period = schedule.everySeconds * 1000
    const next = due + Math.max(original ? 1 : 0, Math.floor((now - due) / period) + 1) * period
    const { modifiedCount } = await work().updateOne(filter, {
      $set: {
        state: 'idle',
        attempts: 0,
        nextRunAt: new Date(resolution === 'executed' ? next : Math.max(now, due + 1)),
        generation: schedule.generation,
        everySeconds: schedule.everySeconds,
        timeoutSeconds: schedule.timeoutSeconds,
      },
      $unset: { leaseOwner: '', leaseUntil: '', runKey: '', runKind: '', nextSchedule: '' },
    })

    return modifiedCount === 1
  }

  return { pending, resolvePending }
}
