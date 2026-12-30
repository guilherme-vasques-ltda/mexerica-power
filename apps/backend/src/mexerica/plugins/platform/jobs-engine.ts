import { randomUUID } from 'node:crypto'

import { pluginActivity } from './activity'
import { JOB_LIMITS, JobNotDispatched, backoff, isLive, teamKey } from './jobs-model'
import { pendingJobs, savePendingSchedule } from './jobs-pending'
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
  const hold = (row: JobRow, epoch: number) =>
    work().updateOne(fenced(row, epoch), {
      $set: { state: 'uncertain' },
      $unset: { leaseOwner: '', leaseUntil: '' },
    })

  /** Creates the instance's job rows from its declaration. Does nothing unless the instance is active. */
  async function scheduleInstance(key: InstanceKey): Promise<number> {
    await workIndexes()
    const manifest = deps.manifest(key.pluginId)
    const row = await deps.instance(key)

    if (!manifest || !row || !isLive(row, row.generation)) return 0
    const now = clock()

    for (const job of manifest.jobs) {
      const id = jobRowId(key, job.id)
      const settings = {
        generation: row.generation,
        everySeconds: job.everySeconds,
        timeoutSeconds: job.timeoutSeconds,
      }
      const nextRunAt = new Date(now + job.everySeconds * 1000)
      const staleGeneration = { $lt: ['$generation', row.generation] }
      await work().updateOne(
        { _id: id },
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
            nextRunAt,
            ...settings,
          },
        },
        { upsert: true },
      )
      await work().updateOne({ _id: id, state: 'idle', generation: { $lte: row.generation } }, [
        {
          $set: {
            ...settings,
            nextRunAt: { $cond: [staleGeneration, nextRunAt, '$nextRunAt'] },
            attempts: { $cond: [staleGeneration, 0, '$attempts'] },
          },
        },
      ])
      await savePendingSchedule(id, { ...settings, nextRunAt })
    }

    return manifest.jobs.length
  }

  /** An effect that already started stays available for verification after deactivation. */
  async function cancelInstance(key: InstanceKey): Promise<number> {
    await workIndexes()
    const scope = {
      kind: 'job' as const,
      teamId: key.teamId,
      pluginId: key.pluginId,
      instanceId: key.instanceId,
    }
    const readJobs =
      deps
        .manifest(key.pluginId)
        ?.jobs.filter(({ id }) => deps.kind?.(key.pluginId, id) === 'read')
        .map(({ id }) => id) ?? []
    await work().updateMany(
      {
        ...scope,
        state: 'running',
        $or: [{ runKind: 'effect' }, { runKind: { $exists: false }, jobId: { $nin: readJobs } }],
      },
      {
        $set: { state: 'uncertain' },
        $unset: { leaseOwner: '', leaseUntil: '' },
      },
    )
    const { deletedCount } = await work().deleteMany({
      ...scope,
      state: { $ne: 'uncertain' },
      runKind: { $ne: 'effect' },
    })

    return deletedCount
  }

  async function execute(claimed: JobRow, epoch: number, tookOver: boolean) {
    const key = teamKey(claimed)
    const kind = deps.kind?.(claimed.pluginId, claimed.jobId) ?? 'effect'

    if (tookOver && (claimed.runKind ?? kind) === 'effect') {
      await hold(claimed, epoch)
      await audit(claimed, 'failed', 'uncertain_effect')

      return
    }
    if (!isLive(await deps.instance(key), claimed.generation)) {
      await drop(claimed, epoch)
      await audit(claimed, 'denied', 'stale_generation')

      return
    }
    const attempt = claimed.attempts + 1
    const runKey = `${claimed._id}@${claimed.nextRunAt.getTime()}#${attempt}:${claimed.generation}`

    if (!(await claimOnce(key, `run:${runKey}`, new Date(clock())))) {
      await settle(claimed, epoch, {
        state: 'idle',
        nextRunAt: new Date(clock() + claimed.everySeconds * 1000),
      })

      return
    }
    const dispatched = await work().updateOne(fenced(claimed, epoch), {
      $set: { runKey, runKind: kind },
    })
    if (dispatched.matchedCount !== 1) return
    if (!isLive(await deps.instance(key), claimed.generation)) {
      await drop(claimed, epoch)
      await audit(claimed, 'denied', 'stale_generation')

      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
    }, claimed.timeoutSeconds * 1000)
    let failure: { cause: unknown } | undefined

    try {
      await Promise.race([
        deps.run(key, claimed.jobId, { signal: controller.signal, attempt, runKey }),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () => {
            reject(new Error('timeout'))
          })
        }),
      ])
    } catch (cause) {
      failure = { cause }
    } finally {
      clearTimeout(timer)
    }
    if (controller.signal.aborted) failure = { cause: new Error('timeout') }
    if (kind === 'effect' && failure && !(failure.cause instanceof JobNotDispatched)) {
      await hold(claimed, epoch)
      await audit(claimed, 'failed', 'uncertain_effect')

      return
    }
    if (!isLive(await deps.instance(key), claimed.generation)) {
      if (kind === 'effect') await hold(claimed, epoch)
      else await drop(claimed, epoch)
      await audit(claimed, 'denied', 'stale_generation')

      return
    }
    const now = clock()
    const next = new Date(now + claimed.everySeconds * 1000)

    if (!failure) {
      await settle(claimed, epoch, { state: 'idle', attempts: 0, nextRunAt: next })
      await audit(claimed, 'ok', 'ok')
    } else if (attempt >= JOB_LIMITS.attempts) {
      await settle(claimed, epoch, { state: 'idle', attempts: 0, nextRunAt: next })
      await audit(claimed, 'failed', 'error')
    } else {
      await settle(claimed, epoch, {
        state: 'idle',
        attempts: attempt,
        nextRunAt: new Date(now + backoff(attempt)),
      })
      await audit(claimed, 'failed', 'retry_later')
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

  return { scheduleInstance, cancelInstance, ...pendingJobs(deps, clock), tick }
}
