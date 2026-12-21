import { randomUUID } from 'node:crypto'

import { config } from '@/config'

import { pluginActivity } from './activity'
import { defaultLifecycle } from './lifecycle'
import { officialRegistry } from './registry'
import { pluginStore } from './store'
import { jobRowId, work, workIndexes, claimOnce } from './work'

import type { ActivityReason, ActivitySink } from './activity'
import type { InstanceKey, InstanceRow } from './store'
import type { JobRow } from './work'
import type { PluginManifest } from '@mexerica/plugin-sdk'

export const JOB_LIMITS = {
  attempts: 3,
  backoffMs: 5_000,
  backoffCapMs: 300_000,
  concurrent: 4,
  /** A slot missed by more than this many periods is skipped, not replayed in a burst. */
  lateFactor: 2,
  leaseGraceMs: 15_000,
} as const

/** The job may already have changed something outside. It is never run again; it becomes a pending item. */
export class UncertainEffect extends Error {
  constructor() {
    super('uncertain_effect')
    this.name = 'UncertainEffect'
  }
}

export type JobRun = { signal: AbortSignal; attempt: number; runKey: string }
export type JobKind = 'read' | 'effect'

export type JobsDeps = {
  manifest: (pluginId: string) => PluginManifest | undefined
  instance: (key: InstanceKey) => Promise<InstanceRow | undefined>
  /** Runs the plugin's job handler under the current generation; throws if the instance is off. */
  run: (key: InstanceKey, jobId: string, run: JobRun) => Promise<unknown>
  /** A `read` job may be taken over after a crash; an `effect` job may not. Unknown is `effect`. */
  kind?: (pluginId: string, jobId: string) => JobKind
  activity?: ActivitySink
  now?: () => number
  owner?: string
  concurrent?: number
}

const teamKey = (row: Pick<JobRow, 'teamId' | 'pluginId' | 'instanceId'>): InstanceKey => ({
  teamId: row.teamId,
  pluginId: row.pluginId,
  instanceId: row.instanceId,
  subjectKind: 'team',
  subjectId: row.teamId,
})

export const backoff = (attempt: number) =>
  Math.min(JOB_LIMITS.backoffMs * 4 ** (attempt - 1), JOB_LIMITS.backoffCapMs)

const isLive = (row: InstanceRow | undefined, generation: number) =>
  !!row && row.desired === 'active' && row.effective === 'active' && row.generation === generation

export function createJobs(deps: JobsDeps) {
  const clock = deps.now ?? Date.now
  const owner = deps.owner ?? randomUUID()
  const sink = deps.activity ?? pluginActivity
  const cap = deps.concurrent ?? JOB_LIMITS.concurrent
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
      $unset: { leaseOwner: '', leaseUntil: '', runKey: '' },
    })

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
    const { deletedCount } = await work().deleteMany({
      kind: 'job',
      teamId: key.teamId,
      pluginId: key.pluginId,
      instanceId: key.instanceId,
      state: { $ne: 'uncertain' },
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
      {
        $set: { state: 'idle', attempts: 0, nextRunAt: new Date(clock() + 1000) },
        $unset: { leaseOwner: '', leaseUntil: '', runKey: '' },
      },
    )

    return modifiedCount === 1
  }

  async function execute(claimed: JobRow, epoch: number, tookOver: boolean) {
    const key = teamKey(claimed)
    const kind = deps.kind?.(claimed.pluginId, claimed.jobId) ?? 'effect'

    if (!isLive(await deps.instance(key), claimed.generation)) {
      await drop(claimed, epoch)
      await audit(claimed, 'denied', 'stale_generation')

      return
    }
    if (tookOver && kind === 'effect') {
      await settle(claimed, epoch, { state: 'uncertain' })
      await audit(claimed, 'failed', 'uncertain_effect')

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
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
    }, claimed.timeoutSeconds * 1000)
    let failure: unknown

    try {
      await Promise.race([
        deps.run(key, claimed.jobId, { signal: controller.signal, attempt, runKey }),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () => {
            reject(new Error('timeout'))
          })
        }),
      ])
    } catch (error) {
      failure = error
    } finally {
      clearTimeout(timer)
    }
    if (!isLive(await deps.instance(key), claimed.generation)) {
      await drop(claimed, epoch)
      await audit(claimed, 'denied', 'stale_generation')

      return
    }
    const now = clock()
    const next = new Date(now + claimed.everySeconds * 1000)

    if (!failure) {
      await settle(claimed, epoch, { state: 'idle', attempts: 0, nextRunAt: next })
      await audit(claimed, 'ok', 'ok')
    } else if (failure instanceof UncertainEffect) {
      await settle(claimed, epoch, { state: 'uncertain' })
      await audit(claimed, 'failed', 'uncertain_effect')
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

  return { scheduleInstance, cancelInstance, pending, resolvePending, tick }
}

/**
 * Ticks the job table beside the delegation worker. The flag is read on every tick, so with it off
 * nothing is claimed, run or scheduled. Returns the disposer for the one existing worker to call.
 */
export function startPlatformWork(
  deps: JobsDeps,
  enabled: () => boolean = () => config.mexericaPluginPlatform.enabled,
  everyMs = 5_000,
) {
  const jobs = createJobs(deps)
  let running = false
  const timer = setInterval(() => {
    if (running || !enabled()) return
    running = true
    void jobs
      .tick()
      .catch(() => {
        console.warn('[plugins] platform work unavailable')
      })
      .finally(() => {
        running = false
      })
  }, everyMs)

  timer.unref()

  return () => {
    clearInterval(timer)
  }
}

/** No official plugin has backend code yet, so nothing is scheduled and the table stays empty. */
export function platformJobsDeps(): JobsDeps {
  const manifest = (pluginId: string) => officialRegistry().entries.find((m) => m.id === pluginId)
  const lifecycle = defaultLifecycle(manifest, () => undefined)

  return {
    manifest,
    instance: async (key) => {
      const found = await pluginStore.get(key)

      return found.found ? found.row : undefined
    },
    run: async (key, jobId, run) => {
      await lifecycle.invoke(key, `job:${jobId}`, run)
    },
  }
}
