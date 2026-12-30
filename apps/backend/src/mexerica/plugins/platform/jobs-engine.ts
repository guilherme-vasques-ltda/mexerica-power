import { randomUUID } from 'node:crypto'

import { pluginActivity } from './activity'
import { JOB_LIMITS, UncertainEffect, backoff, isLive, runJob, teamKey } from './jobs-model'
import { Denied } from './lifecycle-model'
import { jobRowId, work, workIndexes, claimOnce } from './work'

import type { ActivityReason, ActivitySink } from './activity'
import type { JobsDeps } from './jobs-model'
import type { InstanceKey } from './store'
import type { JobRow } from './work'

export function createJobs(deps: JobsDeps) {
  const clock = deps.now ?? Date.now
  const owner = deps.owner ?? randomUUID()
  const sink = deps.activity ?? pluginActivity
  const cap = JOB_LIMITS.concurrent
  let active = 0

  const audit = (row: JobRow, outcome: 'ok' | 'denied' | 'failed', reason: ActivityReason) =>
    sink
      .record({
        teamId: row.teamId,
        pluginId: row.pluginId,
        instanceId: row.instanceId,
        operation: 'job',
        outcome,
        reason,
        revision: row.generation,
      })
      .catch(() => {})
  const fenced = (row: JobRow, epoch: number) => ({
    _id: row._id,
    leaseOwner: owner,
    leaseEpoch: epoch,
  })
  const drop = (row: JobRow, epoch: number) => work().deleteOne(fenced(row, epoch))
  const settle = (row: JobRow, epoch: number, set: Partial<JobRow>) =>
    work().updateOne(fenced(row, epoch), {
      $set: set,
      $unset: { leaseOwner: '', leaseUntil: '', runKey: '', runKind: '' },
    })
  const hold = async (row: JobRow, epoch: number) => {
    const { matchedCount } = await settle(row, epoch, { state: 'uncertain' })

    if (matchedCount) await audit(row, 'failed', 'uncertain_effect')
  }

  /** Creates the instance's job rows from its declaration. Does nothing unless the instance is active. */
  async function scheduleInstance(key: InstanceKey): Promise<number> {
    await workIndexes()
    const manifest = deps.manifest(key.pluginId)
    const row = await deps.instance(key)

    if (!manifest || !row || !isLive(row, row.generation)) return 0
    const now = clock()

    for (const job of manifest.jobs)
      await work().updateOne(
        { _id: jobRowId(key, job.id) },
        {
          $setOnInsert: {
            kind: 'job',
            teamId: key.teamId,
            pluginId: key.pluginId,
            instanceId: key.instanceId,
            jobId: job.id,
            state: 'idle',
            attempts: 0,
            leaseEpoch: 0,
            nextRunAt: new Date(now + job.everySeconds * 1000),
          },
          $set: {
            generation: row.generation,
            everySeconds: job.everySeconds,
            timeoutSeconds: job.timeoutSeconds,
          },
        },
        { upsert: true },
      )

    return manifest.jobs.length
  }

  /** Removes every job of the instance. A pending uncertain one stays: someone has to look at it. */
  async function cancelInstance(key: InstanceKey): Promise<number> {
    await workIndexes()
    const scope = {
      kind: 'job' as const,
      teamId: key.teamId,
      pluginId: key.pluginId,
      instanceId: key.instanceId,
    }

    await work().updateMany(
      { ...scope, state: 'running', runKind: { $ne: 'read' } },
      {
        $set: { state: 'uncertain' },
        $unset: { leaseOwner: '', leaseUntil: '', runKey: '', runKind: '' },
      },
    )
    const { deletedCount } = await work().deleteMany({
      ...scope,
      $or: [{ state: 'idle' }, { state: 'running', runKind: 'read' }],
    })

    return deletedCount
  }

  async function pending(
    teamId: string,
  ): Promise<{ pluginId: string; instanceId: string; jobId: string }[]> {
    await workIndexes()
    const rows = await work().find({ kind: 'job', teamId, state: 'uncertain' }).toArray()

    return (rows as JobRow[]).map(({ pluginId, instanceId, jobId }) => ({
      pluginId,
      instanceId,
      jobId,
    }))
  }

  /** The person checked the outside effect; the job runs on its schedule again. */
  async function resolvePending(key: InstanceKey, jobId: string): Promise<boolean> {
    await workIndexes()
    const { modifiedCount } = await work().updateOne(
      { _id: jobRowId(key, jobId), state: 'uncertain' },
      [
        {
          $set: {
            state: 'idle',
            attempts: 0,
            nextRunAt: { $add: [new Date(clock()), { $multiply: ['$everySeconds', 1000] }] },
          },
        },
        { $unset: ['leaseOwner', 'leaseUntil', 'runKey', 'runKind'] },
      ],
    )

    return modifiedCount === 1
  }

  async function execute(claimed: JobRow, epoch: number, tookOver: boolean) {
    const key = teamKey(claimed)
    const kind = deps.kind?.(claimed.pluginId, claimed.jobId) ?? 'effect'

    if (tookOver && (kind === 'effect' || claimed.runKind === 'effect')) {
      await hold(claimed, epoch)

      return
    }
    if (!isLive(await deps.instance(key), claimed.generation)) {
      await drop(claimed, epoch)
      await audit(claimed, 'denied', 'stale_generation')

      return
    }
    const attempt = claimed.attempts + 1
    const runKey = `${claimed._id}@${claimed.nextRunAt.getTime()}#${attempt}`

    if (!(await claimOnce(key, `run:${runKey}`, new Date(clock())))) {
      await settle(claimed, epoch, {
        state: 'idle',
        nextRunAt: new Date(clock() + claimed.everySeconds * 1000),
      })

      return
    }
    const started = await work().updateOne(fenced(claimed, epoch), { $set: { runKind: kind } })

    if (!started.matchedCount) return
    const result = await runJob(
      (signal) => deps.run(key, claimed.jobId, { signal, attempt, runKey }),
      claimed.timeoutSeconds * 1000,
    )
    const failure = result.ok ? undefined : result.error
    const refusedBeforeDispatch = failure instanceof Denied && !failure.started

    if (
      failure instanceof UncertainEffect ||
      (kind === 'effect' && !result.ok && !refusedBeforeDispatch)
    ) {
      await hold(claimed, epoch)

      return
    }
    const stillLive = await deps.instance(key).then(
      (row) => isLive(row, claimed.generation),
      (error: unknown) => {
        if (kind === 'effect') return false
        throw error
      },
    )

    if (!stillLive) {
      if (kind === 'effect' && !refusedBeforeDispatch) {
        await hold(claimed, epoch)

        return
      }
      await drop(claimed, epoch)
      await audit(claimed, 'denied', 'stale_generation')

      return
    }
    const now = clock()
    const next = new Date(now + claimed.everySeconds * 1000)

    if (result.ok) {
      const settled = await settle(claimed, epoch, { state: 'idle', attempts: 0, nextRunAt: next })
      if (settled.matchedCount) await audit(claimed, 'ok', 'ok')
    } else if (attempt >= JOB_LIMITS.attempts) {
      const settled = await settle(claimed, epoch, { state: 'idle', attempts: 0, nextRunAt: next })
      if (settled.matchedCount) await audit(claimed, 'failed', 'error')
    } else {
      const settled = await settle(claimed, epoch, {
        state: 'idle',
        attempts: attempt,
        nextRunAt: new Date(now + backoff(attempt)),
      })
      if (settled.matchedCount) await audit(claimed, 'failed', 'retry_later')
    }
  }

  /** Atomically takes one due job, or one whose lease expired. Returns what it was before. */
  async function claim(
    now: number,
  ): Promise<{ row: JobRow; epoch: number; tookOver: boolean } | undefined> {
    const at = new Date(now)
    const before = (await work().findOneAndUpdate(
      {
        kind: 'job',
        $or: [
          { state: 'idle', nextRunAt: { $lte: at } },
          { state: 'running', leaseUntil: { $lt: at } },
        ],
      },
      {
        $set: {
          state: 'running',
          leaseOwner: owner,
          leaseUntil: new Date(now + JOB_LIMITS.leaseGraceMs),
        },
        $inc: { leaseEpoch: 1 },
      },
      { sort: { nextRunAt: 1 }, returnDocument: 'before' },
    )) as JobRow | null

    if (!before) return undefined
    const epoch = before.leaseEpoch + 1

    await work().updateOne(fenced(before, epoch), {
      $set: { leaseUntil: new Date(now + before.timeoutSeconds * 1000 + JOB_LIMITS.leaseGraceMs) },
    })

    return { row: before, epoch, tookOver: before.state === 'running' }
  }

  /** One pass: claims what is due, up to the process limit, and runs it. Returns how many ran or were settled. */
  async function tick(): Promise<number> {
    await workIndexes()
    const started: Promise<void>[] = []

    while (active < cap) {
      const now = clock()
      const got = await claim(now)

      if (!got) break
      const { row, epoch, tookOver } = got
      const late =
        !tookOver &&
        row.attempts === 0 &&
        now - row.nextRunAt.getTime() > JOB_LIMITS.lateFactor * row.everySeconds * 1000

      if (late) {
        await settle(row, epoch, {
          state: 'idle',
          nextRunAt: new Date(now + row.everySeconds * 1000),
        })
        await audit(row, 'denied', 'late')
        started.push(Promise.resolve())
        continue
      }
      active++
      started.push(
        execute(row, epoch, tookOver)
          .catch(() => {})
          .finally(() => {
            active--
          }),
      )
    }
    await Promise.all(started)

    return started.length
  }

  return { scheduleInstance, cancelInstance, pending, resolvePending, tick }
}
